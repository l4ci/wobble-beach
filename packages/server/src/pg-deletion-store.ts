import type pg from 'pg';
import { deleteAccountReplays } from './pg-replay-store';
import { deleteAccountMatches } from './pg-match-store';
import { deleteAccountLedger } from './pg-ledger';
import { deleteAccountQuests } from './pg-quest-ledger';
import { deleteAccountProgress } from './pg-achievement-progress';
import { deleteAccountReferrals } from './pg-referral-store';
import type { DeletionIntent } from './deletion-journal';
import { DELETION_JOURNAL_LOCK, DeletionPendingError, type AccountDeletionStore } from './deletion-store';
import { AccountSaveError } from './account-save-store';
import { assertAccountNotFenced } from './pg-account-transaction';

async function purge(client:pg.PoolClient,intent:DeletionIntent):Promise<void> {
 const account=await client.query<{email:string}>('SELECT email FROM accounts WHERE id=$1 FOR UPDATE',[intent.accountId]);
 await client.query('SELECT id FROM devices WHERE account_id=$1 OR secret_hash=ANY($2::text[]) ORDER BY id FOR UPDATE',[intent.accountId,intent.deviceHashes]);
 const email=account.rows[0]?.email;
 await client.query('DELETE FROM account_login_grants WHERE account_id=$1 OR ($2::text IS NOT NULL AND email=$2)',[intent.accountId,email??null]);
 await client.query('DELETE FROM devices WHERE account_id=$1 OR secret_hash=ANY($2::text[])',[intent.accountId,intent.deviceHashes]);
 for(const hash of intent.deviceHashes)await client.query('INSERT INTO revoked_device_tokens(token_hash) VALUES($1) ON CONFLICT DO NOTHING',[hash]);
 await deleteAccountReplays(client,intent.accountId);
 await deleteAccountMatches(client,intent.accountId);
 await deleteAccountLedger(client,intent.accountId);
 await deleteAccountQuests(client,intent.accountId);
 await deleteAccountProgress(client,intent.accountId);
 await deleteAccountReferrals(client,intent.accountId);
 await client.query('DELETE FROM accounts WHERE id=$1',[intent.accountId]);
 await client.query('DELETE FROM pending_account_deletions WHERE account_id=$1',[intent.accountId]);
}
export function pgDeletions(pool:pg.Pool):AccountDeletionStore {
 async function locked<T>(run:(client:pg.PoolClient)=>Promise<T>):Promise<T>{
  const client=await pool.connect();let acquired=false;
  try{await client.query('SELECT pg_advisory_lock($1)',[DELETION_JOURNAL_LOCK]);acquired=true;return await run(client);}
  finally{if(acquired)await client.query('SELECT pg_advisory_unlock($1)',[DELETION_JOURNAL_LOCK]).catch(()=>undefined);client.release();}
 }
 return {
  delete(proof,grantHash,journal,hooks={}){return locked(async client=>{
   let fenced=false;
   try{
    await client.query('BEGIN');
    const a=await client.query<{email:string;auth_epoch:string}>('SELECT email,auth_epoch FROM accounts WHERE id=$1 FOR UPDATE',[proof.accountId]);
    const account_=a.rows[0];if(!account_)throw new AccountSaveError('unauthorized');await assertAccountNotFenced(client,proof.accountId);
    const devices=await client.query<{secret_hash:string}>('SELECT secret_hash FROM devices WHERE account_id=$1 ORDER BY id FOR UPDATE',[proof.accountId]);
    const at=proof.now();
    const s=await client.query('SELECT token_hash FROM account_sessions WHERE token_hash=$1 AND account_id=$2 AND idle_at>$3 AND absolute_at>$3 FOR UPDATE',[proof.sessionHash,proof.accountId,at]);
    if(!s.rowCount)throw new AccountSaveError('unauthorized');
    const grant=await client.query('SELECT token_hash FROM account_deletion_grants WHERE token_hash=$1 AND account_id=$2 AND session_hash=$3 AND auth_epoch=$4 AND expires_at>$5 FOR UPDATE',[grantHash,proof.accountId,proof.sessionHash,account_.auth_epoch,at]);
    if(!grant.rowCount)throw new AccountSaveError('invalid-choice');
    const intent:DeletionIntent={accountId:proof.accountId,deviceHashes:devices.rows.map(d=>d.secret_hash).sort()};
    await client.query('INSERT INTO pending_account_deletions(account_id,device_hashes) VALUES($1,$2)',[intent.accountId,intent.deviceHashes]);
    await client.query('DELETE FROM account_deletion_grants WHERE token_hash=$1',[grantHash]);
    // Mark uncertain before COMMIT: a disconnected commit may already be durable.
    fenced=true;await client.query('COMMIT');
    await journal.append(intent); // append+fsync before any data purge
    await hooks.beforePurge?.();
    await client.query('BEGIN');await purge(client,intent);await hooks.beforePurgeCommit?.();await client.query('COMMIT');
    await hooks.afterCommit?.();
   }catch(error){await client.query('ROLLBACK').catch(()=>undefined);if(fenced)throw new DeletionPendingError(error);throw error;}
  });},
  reconcile(journal){return locked(async client=>{
   const durable=await journal.read(); // Never creates or replaces a missing/corrupt journal.
   const pending=await client.query<{account_id:string;device_hashes:string[]}>('SELECT account_id,device_hashes FROM pending_account_deletions ORDER BY account_id');
   for(const row of pending.rows){const intent={accountId:row.account_id,deviceHashes:row.device_hashes};await journal.append(intent);durable.push(intent);}
   const grouped=new Map<string,Set<string>>();for(const intent of durable){const hashes=grouped.get(intent.accountId)??new Set<string>();for(const hash of intent.deviceHashes)hashes.add(hash);grouped.set(intent.accountId,hashes);}
   try{await client.query('BEGIN');for(const [accountId,hashes]of grouped)await purge(client,{accountId,deviceHashes:[...hashes].sort()});await client.query('COMMIT');}
   catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}
  });},
 };
}
