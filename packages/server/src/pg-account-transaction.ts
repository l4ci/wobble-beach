import type pg from 'pg';
import { AccountSaveError, type AccountProof } from './account-save-store';
import { CloudUnavailableError } from './store';

interface DeviceState { readonly revision:number; readonly linked:boolean }

export async function assertAccountNotFenced(client:Pick<pg.PoolClient,'query'>,accountId:string):Promise<void> {
 if((await client.query('SELECT account_id FROM pending_account_deletions WHERE account_id=$1',[accountId])).rowCount)throw new CloudUnavailableError();
}

/** Owns account → device → session locking and cleanup. Callbacks must not end the transaction or release/retain the client. */
export async function withAccountTransaction<T>(pool:pg.Pool,proof:AccountProof,device:string,run:(client:pg.PoolClient,deviceState:DeviceState)=>Promise<T>):Promise<T> {
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const account=await client.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE',[proof.accountId]);
  if(!account.rowCount)throw new AccountSaveError('unauthorized');
  await assertAccountNotFenced(client,proof.accountId);
  const d=await client.query<{account_id:string|null;cloud_revision:string}>('SELECT account_id,cloud_revision FROM devices WHERE id=$1 FOR UPDATE',[device]);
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
