import type pg from 'pg';
import { adminAccountPage, ADMIN_ACCOUNT_PAGE_SIZE } from './admin-accounts';
import { DAY_MS, seriesStart } from './admin-store';
import { LAST_ONLINE_WRITE_MS, VISIT_GAP_MS, type AuthStore, type CodeAttempt } from './auth-store';
import { DEFAULT_POOL_CONFIG } from './config';
import { DELETION_JOURNAL_LOCK } from './deletion-store';
import { assertAccountNotFenced } from './pg-account-transaction';
import { CloudUnavailableError } from './store';
export interface PgAuthStoreOptions { /** Runs inside the transaction; tests hold a real login/issuance commit. */ beforeCommit?:(operation:'issue'|'redeem')=>Promise<void>; /** Longest wait for the deletion-journal lock before the request fails (503). */ lockTimeoutMs?:number }
export function pgAuthStore(pool:pg.Pool,options:PgAuthStoreOptions={}):AuthStore {
 const lockTimeoutMs=options.lockTimeoutMs??DEFAULT_POOL_CONFIG.lockTimeoutMs;
 /** Takes the deletion-journal lock, waiting at most `lockTimeoutMs` (this transaction only). */
 const journalLock=async(c:pg.PoolClient)=>{await c.query("SELECT set_config('lock_timeout',$1,true)",[String(lockTimeoutMs)]);await c.query('SELECT pg_advisory_xact_lock($1)',[DELETION_JOURNAL_LOCK]);};
 return {
  async accountsPage(cursor){
   // The page is cut first, so devices are counted for at most one page of accounts, in the same statement. The count is a
   // subquery per page row, so each row is one probe of devices_account_id_idx (038); a join merges the whole index instead.
   const result=await pool.query<{id:string;last_online_at:Date|null;devices:string}>(`WITH page AS (SELECT id,last_online_at FROM accounts a
    WHERE activated AND NOT EXISTS(SELECT 1 FROM pending_account_deletions p WHERE p.account_id=a.id)
    AND ($1::uuid IS NULL OR
      ($2::timestamptz IS NULL AND last_online_at IS NULL AND id>$1::uuid) OR
      ($2::timestamptz IS NOT NULL AND (last_online_at IS NULL OR last_online_at<$2 OR (last_online_at=$2 AND id>$1::uuid))))
    ORDER BY last_online_at DESC NULLS LAST,id ASC LIMIT $3)
    SELECT page.id,page.last_online_at,(SELECT count(*) FROM devices d WHERE d.account_id=page.id
      AND NOT EXISTS(SELECT 1 FROM revoked_device_tokens r WHERE r.token_hash=d.secret_hash)) AS devices FROM page
    ORDER BY page.last_online_at DESC NULLS LAST,page.id ASC`,[cursor?.accountId??null,cursor?.lastOnlineAt??null,ADMIN_ACCOUNT_PAGE_SIZE+1]);
   return adminAccountPage(result.rows.map(row=>({accountId:row.id,lastOnlineAt:row.last_online_at?.toISOString()??null,deviceCount:Number(row.devices)})));
  },
  async stats(now){
   const r=await pool.query<{total:string;week:string;month:string;unknown:string}>(`SELECT count(*) AS total,
    count(*) FILTER(WHERE created_at >= $1 AND created_at <= $3) AS week,
    count(*) FILTER(WHERE created_at >= $2 AND created_at <= $3) AS month,
    count(*) FILTER(WHERE created_at IS NULL) AS unknown FROM accounts a
    WHERE activated AND NOT EXISTS(SELECT 1 FROM pending_account_deletions p WHERE p.account_id=a.id)`,[new Date(now-7*DAY_MS),new Date(now-30*DAY_MS),new Date(now)]);
   const a=r.rows[0];if(!a)throw new Error('account stats query returned no row');return {total:Number(a.total),new7Days:Number(a.week),new30Days:Number(a.month),unknownCreatedAt:Number(a.unknown)};
  },
  async accountsPerDay(now){
   const r=await pool.query<{day:string;accounts:string}>(`SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,count(*) AS accounts FROM accounts a
    WHERE activated AND created_at >= $1 AND created_at <= $2 AND NOT EXISTS(SELECT 1 FROM pending_account_deletions p WHERE p.account_id=a.id)
    GROUP BY 1`,[new Date(seriesStart(now)),new Date(now)]);
   return r.rows.map(row=>({day:row.day,accounts:Number(row.accounts)}));
  },
  async accountByEmail(email){const r=await pool.query<{id:string;is_admin:boolean}>('SELECT id,is_admin FROM accounts WHERE email=$1 AND activated',[email]);const a=r.rows[0];return a?{accountId:a.id,isAdmin:a.is_admin,email}:null;},
  async issue(g,now){
   if(!g.requestHash)throw new Error('login grant needs a requestHash');
   const c=await pool.connect();try{await c.query('BEGIN');await journalLock(c);await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[g.email]);
    await c.query('DELETE FROM account_login_grants WHERE expires_at<=$1',[now]);await c.query('DELETE FROM account_sessions WHERE idle_at<=$1 OR absolute_at<=$1',[now]);await c.query('DELETE FROM account_deletion_grants WHERE expires_at<=$1',[now]);
    await c.query('DELETE FROM accounts a WHERE NOT activated AND NOT EXISTS(SELECT 1 FROM account_login_grants g WHERE g.account_id=a.id)');
    let a=(await c.query<{id:string;auth_epoch:string}>('SELECT id,auth_epoch FROM accounts WHERE email=$1 FOR UPDATE',[g.email])).rows[0];
    if(a)await assertAccountNotFenced(c,a.id);if(g.accountId&&a?.id!==g.accountId)throw new CloudUnavailableError();
    if(!a)a=(await c.query<{id:string;auth_epoch:string}>('INSERT INTO accounts(email,activated,created_at) VALUES($1,false,NULL) RETURNING id,auth_epoch',[g.email])).rows[0]!;
    await c.query('INSERT INTO account_login_grants(token_hash,email,account_id,expires_at,auth_epoch,request_hash,code_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',[g.hash,g.email,a.id,g.expiresAt,a.auth_epoch,g.requestHash,g.codeHash??null]);await options.beforeCommit?.('issue');await c.query('COMMIT');
   }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  },
  async hasGrant(hash,now){return (await pool.query('SELECT 1 FROM account_login_grants WHERE token_hash=$1 AND expires_at>$2',[hash,now])).rowCount===1;},
  async attemptCode(requestHash,now,maxAttempts):Promise<CodeAttempt>{
   // One statement: the row lock serialises concurrent guesses and the limit is re-checked on the updated row,
   // so parallel requests cannot count past `maxAttempts`.
   const r=await pool.query<{token_hash:string;code_hash:string;code_attempts:number}>(`UPDATE account_login_grants SET code_attempts=code_attempts+1
    WHERE token_hash=(SELECT token_hash FROM account_login_grants WHERE request_hash=$1 AND code_hash IS NOT NULL AND expires_at>$2 ORDER BY expires_at DESC,token_hash LIMIT 1)
    AND code_attempts<$3 RETURNING token_hash,code_hash,code_attempts`,[requestHash,now,maxAttempts]);
   const row=r.rows[0];if(row)return {status:'counted',tokenHash:row.token_hash,codeHash:row.code_hash,attempts:row.code_attempts};
   const spent=await pool.query('SELECT 1 FROM account_login_grants WHERE request_hash=$1 AND code_hash IS NOT NULL AND expires_at>$2 AND code_attempts>=$3 LIMIT 1',[requestHash,now,maxAttempts]);
   return {status:spent.rowCount?'locked':'none'};
  },
  async redeem(hash,s,replaced){
   if(!s.requestHash)throw new Error('redeem needs a requestHash');
   const c=await pool.connect();try{await c.query('BEGIN');await journalLock(c);
    const candidate=(await c.query<{email:string}>('SELECT email FROM account_login_grants WHERE token_hash=$1 AND request_hash=$2',[hash,s.requestHash])).rows[0];
    if(!candidate){
     // No live grant for this browser: a retry of a link it already redeemed, whose first session is still live (the response was most likely lost).
     const at=s.clock?.()??s.now;
     const r=(await c.query<{account_id:string}>('SELECT account_id FROM account_redeemed_grants WHERE token_hash=$1 AND request_hash=$2 AND expires_at>$3',[hash,s.requestHash,at])).rows[0];if(!r){await c.query('ROLLBACK');return null;}
     const a=(await c.query<{id:string;is_admin:boolean;email:string}>('SELECT id,is_admin,email FROM accounts WHERE id=$1 AND activated FOR UPDATE',[r.account_id])).rows[0];if(!a){await c.query('ROLLBACK');return null;}await assertAccountNotFenced(c,a.id);
     const old=await c.query<{token_hash:string}>('SELECT token_hash FROM account_sessions WHERE token_hash=(SELECT session_hash FROM account_redeemed_grants WHERE token_hash=$1) AND account_id=$2 AND idle_at>$3 AND absolute_at>$3 FOR SHARE',[hash,a.id,at]);if(!old.rowCount){await c.query('ROLLBACK');return null;}
     // The first session stays: two retries in flight must not invalidate each other's cookie. It is also the anchor, so a logout ends retries.
     if(replaced)await c.query('DELETE FROM account_sessions WHERE token_hash=$1',[replaced]);
     await c.query('INSERT INTO account_sessions(token_hash,account_id,csrf_hash,idle_at,absolute_at) VALUES($1,$2,$3,$4,$5)',[s.hash,a.id,s.csrfHash,at+s.idleMs,at+s.absoluteMs]);
     await c.query('COMMIT');return {accountId:a.id,isAdmin:a.is_admin,email:a.email,firstActivation:false};
    }
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[candidate.email]);const at=s.clock?.()??s.now;
    const g=(await c.query<{email:string;account_id:string;auth_epoch:string}>('DELETE FROM account_login_grants WHERE token_hash=$1 AND expires_at>$2 RETURNING email,account_id,auth_epoch',[hash,at])).rows[0];if(!g){await c.query('ROLLBACK');return null;}
    const a=(await c.query<{id:string;is_admin:boolean;auth_epoch:string;activated:boolean}>('SELECT id,is_admin,auth_epoch,activated FROM accounts WHERE email=$1 FOR UPDATE',[g.email])).rows[0];
    if(!a||a.id!==g.account_id||a.auth_epoch!==g.auth_epoch){await c.query('COMMIT');return null;}await assertAccountNotFenced(c,a.id);
    await c.query('UPDATE accounts SET created_at=CASE WHEN activated THEN created_at ELSE $2 END,activated=true WHERE id=$1',[a.id,new Date(at)]);
    if(replaced)await c.query('DELETE FROM account_sessions WHERE token_hash=$1',[replaced]);
    await c.query('INSERT INTO account_sessions(token_hash,account_id,csrf_hash,idle_at,absolute_at) VALUES($1,$2,$3,$4,$5)',[s.hash,a.id,s.csrfHash,at+s.idleMs,at+s.absoluteMs]);
    if(s.retryMs){await c.query('DELETE FROM account_redeemed_grants WHERE expires_at<=$1',[at]);await c.query('INSERT INTO account_redeemed_grants(token_hash,request_hash,account_id,session_hash,expires_at) VALUES($1,$2,$3,$4,$5)',[hash,s.requestHash,a.id,s.hash,at+s.retryMs]);}
    await options.beforeCommit?.('redeem');await c.query('COMMIT');return {accountId:a.id,isAdmin:a.is_admin,email:g.email,firstActivation:!a.activated};
   }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  },
  async session(hash,now,idleMs,clock,refreshIdle=true){
   const c=await pool.connect();try{await c.query('BEGIN');
    const a=(await c.query<{id:string;is_admin:boolean;email:string}>('SELECT id,is_admin,email FROM accounts WHERE activated AND id=(SELECT account_id FROM account_sessions WHERE token_hash=$1) FOR SHARE',[hash])).rows[0];
    if(!a){await c.query('ROLLBACK');return null;}await assertAccountNotFenced(c,a.id);const at=clock?.()??now;
    const s=refreshIdle
     ?(await c.query<{csrf_hash:string}>('UPDATE account_sessions SET idle_at=least($2::bigint+$3::bigint,absolute_at) WHERE token_hash=$1 AND account_id=$4 AND idle_at>$2 AND absolute_at>$2 RETURNING csrf_hash',[hash,at,idleMs,a.id])).rows[0]
     :(await c.query<{csrf_hash:string}>('SELECT csrf_hash FROM account_sessions WHERE token_hash=$1 AND account_id=$3 AND idle_at>$2 AND absolute_at>$2 FOR SHARE',[hash,at,a.id])).rows[0];
    if(!s)await c.query('DELETE FROM account_sessions WHERE token_hash=$1 AND (idle_at<=$2 OR absolute_at<=$2)',[hash,at]);
    await c.query('COMMIT');return s?{accountId:a.id,isAdmin:a.is_admin,email:a.email,csrfHash:s.csrf_hash}:null;
   }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  },
  async touch(id,at){
   // One statement: the old values drive the new ones, and the row lock serialises parallel heartbeats, so the 5-minute limit holds.
   const upd=await pool.query<{last_online_at:Date;previous_visit_at:Date|null}>(`UPDATE accounts SET
    previous_visit_at=CASE WHEN last_online_at IS NOT NULL AND last_online_at<=$2::timestamptz-make_interval(secs=>$4) THEN last_online_at ELSE previous_visit_at END,
    last_online_at=$2
    WHERE id=$1 AND activated AND NOT EXISTS(SELECT 1 FROM pending_account_deletions p WHERE p.account_id=accounts.id)
    AND (last_online_at IS NULL OR last_online_at<=$2::timestamptz-make_interval(secs=>$3))
    RETURNING last_online_at,previous_visit_at`,[id,new Date(at),LAST_ONLINE_WRITE_MS/1000,VISIT_GAP_MS/1000]);
   const row=upd.rows[0]??(await pool.query<{last_online_at:Date;previous_visit_at:Date|null}>(`SELECT last_online_at,previous_visit_at FROM accounts a WHERE id=$1 AND activated AND last_online_at IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM pending_account_deletions p WHERE p.account_id=a.id)`,[id])).rows[0];
   return row?{lastOnline:row.last_online_at.getTime(),previousVisit:row.previous_visit_at?.getTime()??null}:null;
  },
  async revoke(hash){await pool.query('DELETE FROM account_sessions WHERE token_hash=$1',[hash]);},
  async setRole(id,isAdmin){const c=await pool.connect();try{await c.query('BEGIN');await c.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE',[id]);await assertAccountNotFenced(c,id);
    const r=await c.query('UPDATE accounts SET is_admin=$2,auth_epoch=auth_epoch+1 WHERE id=$1 AND activated AND is_admin<>$2 RETURNING id',[id,isAdmin]);if(r.rowCount)await c.query('DELETE FROM account_sessions WHERE account_id=$1',[id]);const exists=await c.query('SELECT id FROM accounts WHERE id=$1 AND activated',[id]);await c.query('COMMIT');return !!exists.rowCount;
   }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}},
  async issueDeletion(hash,proof,expiresAt){const c=await pool.connect();try{await c.query('BEGIN');await journalLock(c);
    const a=(await c.query<{email:string;auth_epoch:string}>('SELECT email,auth_epoch FROM accounts WHERE id=$1 FOR UPDATE',[proof.accountId])).rows[0];if(!a){await c.query('ROLLBACK');return null;}await assertAccountNotFenced(c,proof.accountId);
    const s=await c.query('SELECT token_hash FROM account_sessions WHERE token_hash=$1 AND account_id=$2 AND idle_at>$3 AND absolute_at>$3 FOR SHARE',[proof.sessionHash,proof.accountId,proof.now()]);if(!s.rowCount){await c.query('ROLLBACK');return null;}
    await c.query('DELETE FROM account_deletion_grants WHERE expires_at<=$1',[proof.now()]);await c.query('INSERT INTO account_deletion_grants(token_hash,account_id,session_hash,auth_epoch,expires_at) VALUES($1,$2,$3,$4,$5)',[hash,proof.accountId,proof.sessionHash,a.auth_epoch,expiresAt]);await c.query('COMMIT');return a.email;
   }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}},
 };
}
