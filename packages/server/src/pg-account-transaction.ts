import type pg from 'pg';
import { AccountSaveError, type AccountProof } from './account-save-store';
import { CloudUnavailableError } from './store';

interface DeviceState { readonly revision:number; readonly linked:boolean }

export async function assertAccountNotFenced(client:Pick<pg.PoolClient,'query'>,accountId:string):Promise<void> {
 if((await client.query('SELECT account_id FROM pending_account_deletions WHERE account_id=$1',[accountId])).rowCount)throw new CloudUnavailableError();
}

/** Owns account → device → session locking and cleanup. Callbacks must not end the transaction or release/retain the client.
 *  `lock` is the row lock on the account and device: 'update' for anything that writes, 'share' for a pure read, so readers of one account do not wait for each other (they still wait for a writer).
 *  A writer takes `FOR NO KEY UPDATE`, not `FOR UPDATE`: requests never change an account's key, and the weaker lock lets another
 *  account's transaction take `FOR KEY SHARE` on this row (a foreign-key insert, the lock order of a shared ticket in pg-match-store)
 *  without waiting for this request. Deleting the account still takes `FOR UPDATE` and waits for both. */
export async function withAccountTransaction<T>(pool:pg.Pool,proof:AccountProof,device:string,run:(client:pg.PoolClient,deviceState:DeviceState)=>Promise<T>,lock:'update'|'share'='update'):Promise<T> {
 const mode=lock==='share'?'FOR SHARE':'FOR NO KEY UPDATE';
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const account=await client.query('SELECT id FROM accounts WHERE id=$1 '+mode,[proof.accountId]);
  if(!account.rowCount)throw new AccountSaveError('unauthorized');
  await assertAccountNotFenced(client,proof.accountId);
  const d=await client.query<{account_id:string|null;cloud_revision:string}>('SELECT account_id,cloud_revision FROM devices WHERE id=$1 '+mode,[device]);
  // Check after any account/device lock wait, against current authoritative server time.
  const session=await client.query('SELECT token_hash FROM account_sessions WHERE token_hash=$1 AND account_id=$2 AND idle_at>$3 AND absolute_at>$3 FOR SHARE',[proof.sessionHash,proof.accountId,proof.now()]);
  const device_=d.rows[0];
  if(!session.rowCount||!device_)throw new AccountSaveError('unauthorized');
  const owner=device_.account_id;
  if(owner&&owner!==proof.accountId)throw new AccountSaveError('account-linked');
  const result=await run(client,{revision:Number(device_.cloud_revision),linked:!!owner});
  await client.query('COMMIT');
  return result;
 }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}finally{client.release();}
}
