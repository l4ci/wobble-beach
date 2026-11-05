import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { ACCOUNT_REPLAY_MAX, SHARE_TTL_MS, type ReplaySummary } from '@wobble/shared';
import { AccountSaveError, type AccountProof } from './account-save-store';
import { assertAccountNotFenced } from './pg-deletion-store';
import { checkReplaySize, replaySummary, type ReplayStore } from './replay-store';

export async function deleteAccountReplays(client:Pick<pg.PoolClient,'query'>,accountId:string):Promise<void> {
  await client.query('DELETE FROM account_replays WHERE account_id=$1',[accountId]);
}
export function pgReplayStore(pool:pg.Pool):ReplayStore {
  // Match account saves/deletion lock order, including a session recheck after lock waits.
  async function account<T>(proof:AccountProof,device:string,run:(client:pg.PoolClient)=>Promise<T>):Promise<T> {
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      const a=await client.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE',[proof.accountId]);
      if(!a.rowCount)throw new AccountSaveError('unauthorized');await assertAccountNotFenced(client,proof.accountId);
      const d=await client.query<{account_id:string|null}>('SELECT account_id FROM devices WHERE id=$1 FOR UPDATE',[device]);
      const s=await client.query('SELECT token_hash FROM account_sessions WHERE token_hash=$1 AND account_id=$2 AND idle_at>$3 AND absolute_at>$3 FOR SHARE',[proof.sessionHash,proof.accountId,proof.now()]);
      if(!s.rowCount||!d.rowCount)throw new AccountSaveError('unauthorized');
      if(d.rows[0].account_id&&d.rows[0].account_id!==proof.accountId)throw new AccountSaveError('account-linked');
      const out=await run(client);await client.query('COMMIT');return out;
    }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}finally{client.release();}
  }
  return {
    listAccount(proof,device){return account(proof,device,async client=>{
      const rows=await client.query<{id:string;created_at:string;summary:Record<string,unknown>}>('SELECT id,created_at,summary FROM account_replays WHERE account_id=$1 ORDER BY created_at DESC,id COLLATE "C" DESC',[proof.accountId]);
      return rows.rows.map(r=>({id:r.id,createdAt:Number(r.created_at),summary:r.summary}) satisfies ReplaySummary);
    });},
    readAccount(proof,device,id){return account(proof,device,async client=>{
      const rows=await client.query<{body:unknown}>('SELECT body FROM account_replays WHERE account_id=$1 AND id=$2',[proof.accountId,id]);
      return rows.rows[0]??null;
    });},
    putAccount(proof,device,id,body){return account(proof,device,async client=>{
      checkReplaySize(body);
      await client.query('INSERT INTO account_replays(id,account_id,created_at,summary,body) VALUES($1,$2,$3,$4,$5) ON CONFLICT(account_id,id) DO UPDATE SET summary=excluded.summary,body=excluded.body',[id,proof.accountId,proof.now(),JSON.stringify(replaySummary(body)),JSON.stringify(body)]);
      await client.query('DELETE FROM account_replays WHERE account_id=$1 AND id IN (SELECT id FROM account_replays WHERE account_id=$1 ORDER BY created_at DESC,id COLLATE "C" DESC OFFSET $2)',[proof.accountId,ACCOUNT_REPLAY_MAX]);
    });},
    deleteAccount(proof,device,id){return account(proof,device,async client=>{await client.query('DELETE FROM account_replays WHERE account_id=$1 AND id=$2',[proof.accountId,id]);});},
    deleteAllForAccount(id){return deleteAccountReplays(pool,id);},
    async share(body,now){checkReplaySize(body);const id=randomUUID();await pool.query('INSERT INTO shared_replays(id,created_at,expires_at,body) VALUES($1,$2,$3,$4)',[id,now,now+SHARE_TTL_MS,JSON.stringify(body)]);return id;},
    async readShare(id,now){
      // Delete on read, even if the periodic purge has not run yet.
      await pool.query('DELETE FROM shared_replays WHERE id=$1 AND expires_at<=$2',[id,now]);
      const row=await pool.query<{body:unknown}>('SELECT body FROM shared_replays WHERE id=$1 AND expires_at>$2',[id,now]);
      return row.rows[0]??null;
    },
    async purgeExpired(now){await pool.query('DELETE FROM shared_replays WHERE expires_at<=$1',[now]);},
  };
}
