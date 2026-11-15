import type pg from 'pg';
import { withAccountTransaction } from './pg-account-transaction';
import { normalizeCollection, type AccountCollection, type AccountSave, type AccountSaveKnown, type AccountSavePoll } from '@wobble/shared';
import { AccountSaveError, assertAccountGrowth, assertRevision, checkCollectionQuota, type AccountProof, type AccountSaveStore } from './account-save-store';

export interface AccountTransactionOptions { beforeAccountCommit?: (operation:string,accountId:string,deviceId:string)=>Promise<void> }
interface Locked { deviceRevision:number; linked:boolean; account:AccountSave|null; writtenAt:number|null }
function decode(body:string):AccountCollection {const out=normalizeCollection(JSON.parse(body) as unknown);if(!out)throw new Error('invalid stored account collection');return out;}
export function pgAccountSaves(pool:pg.Pool,options:AccountTransactionOptions={}):AccountSaveStore {
 async function transaction<T>(proof:AccountProof,device:string,operation:string,linked:boolean,run:(client:pg.PoolClient,locked:Locked)=>Promise<T>,lock:'update'|'share'='update'):Promise<T> {
  return withAccountTransaction(pool,proof,device,async(client,state)=>{
   if(linked&&!state.linked)throw new AccountSaveError('device-unlinked');
   const current=await client.query<{body:string;revision:string;written_at:string|null}>('SELECT body,revision,written_at FROM account_collections WHERE account_id=$1',[proof.accountId]);
   const row=current.rows[0];
   const result=await run(client,{deviceRevision:state.revision,linked:state.linked,account:row?{collection:decode(row.body),revision:Number(row.revision)}:null,writtenAt:row?.written_at==null?null:Number(row.written_at)});
   await options.beforeAccountCommit?.(operation,proof.accountId,device);
   return result;
  },lock);
 }
 async function deviceCollection(client:pg.PoolClient,device:string):Promise<AccountCollection> {
  const rows=await client.query<{key:string;body:string|null}>('SELECT key,body FROM docs WHERE device_id=$1',[device]);
  const out=normalizeCollection(rows.rows.map(r=>({key:r.key,body:r.body===null?null:JSON.parse(r.body),updatedAt:0})));
  if(!out)throw new Error('invalid stored device collection');return out;
 }
 async function put(client:pg.PoolClient,id:string,collection:AccountCollection,revision:number,now:number):Promise<AccountSave> {
  await client.query('INSERT INTO account_collections(account_id,body,revision,written_at) VALUES($1,$2,$3,$4) ON CONFLICT(account_id) DO UPDATE SET body=excluded.body,revision=excluded.revision,written_at=excluded.written_at',[id,JSON.stringify(collection),revision,now]);
  return {collection,revision};
 }
 return {
  read(proof,device){return transaction(proof,device,'read',false,async(client,state)=>({account:state.account,device:{collection:await deviceCollection(client,device),revision:state.deviceRevision,linked:state.linked}}),'share');},
  poll(proof,device,known:AccountSaveKnown):Promise<AccountSavePoll>{return withAccountTransaction(pool,proof,device,async(client,state)=>{
   // Revision first: an unchanged account costs one indexed lookup, no body, no JSON parse.
   const head=await client.query<{revision:string}>('SELECT revision FROM account_collections WHERE account_id=$1',[proof.accountId]);
   const revision=head.rows[0]?Number(head.rows[0].revision):null;
   if(revision===known.account&&state.revision===known.device&&state.linked===known.linked)return {unchanged:true as const};
   const current=await client.query<{body:string;revision:string}>('SELECT body,revision FROM account_collections WHERE account_id=$1',[proof.accountId]);
   const row=current.rows[0];
   return {account:row?{collection:decode(row.body),revision:Number(row.revision)}:null,device:{collection:await deviceCollection(client,device),revision:state.revision,linked:state.linked}};
  },'share');},
  select(proof,device,selection,limits){return transaction(proof,device,'select',false,async(client,state)=>{
   const revision=state.account?.revision??0;assertRevision(revision,selection.accountRevision);assertRevision(state.deviceRevision,selection.deviceRevision);
   const chosen=selection.choice==='local'?selection.local:state.account?.collection;
   if(!chosen)throw new AccountSaveError('invalid-choice');checkCollectionQuota(chosen,limits);
   if(selection.choice==='local')assertAccountGrowth(state.account?{collection:state.account.collection,writtenAt:state.writtenAt}:null,chosen,proof.now());
   const result=await put(client,proof.accountId,chosen,revision+1,proof.now());
   // One online save: the guest docs of the joining device are not kept beside the account, whichever save won.
   await client.query('DELETE FROM docs WHERE device_id=$1',[device]);
   await client.query('UPDATE devices SET account_id=$2 WHERE id=$1',[device,proof.accountId]);return result;
  });},
  write(proof,device,collection,revision,limits){return transaction(proof,device,'write',true,async(client,state)=>{
   if(!state.account)throw new AccountSaveError('conflict');assertRevision(state.account.revision,revision);checkCollectionQuota(collection,limits);assertAccountGrowth({collection:state.account.collection,writtenAt:state.writtenAt},collection,proof.now());return put(client,proof.accountId,collection,revision+1,proof.now());
  });},
 };
}
