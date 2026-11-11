import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { withAccountTransaction } from './pg-account-transaction';
import { normalizeCollection, type AccountCollection, type AccountSave, type AccountSaveKnown, type AccountSavePoll, type AccountSnapshot } from '@wobble/shared';
import { AccountSaveError, assertRevision, checkCollectionQuota, checkSnapshotQuota, type AccountProof, type AccountSaveLimits, type AccountSaveStore } from './account-save-store';

export interface AccountTransactionOptions { beforeAccountCommit?: (operation:string,accountId:string,deviceId:string)=>Promise<void> }
interface Locked { deviceRevision:number; linked:boolean; account:AccountSave|null }
function decode(body:string):AccountCollection {const out=normalizeCollection(JSON.parse(body) as unknown);if(!out)throw new Error('invalid stored account collection');return out;}
export function pgAccountSaves(pool:pg.Pool,options:AccountTransactionOptions={}):AccountSaveStore {
 async function transaction<T>(proof:AccountProof,device:string,operation:string,linked:boolean,run:(client:pg.PoolClient,locked:Locked)=>Promise<T>,lock:'update'|'share'='update'):Promise<T> {
  return withAccountTransaction(pool,proof,device,async(client,state)=>{
   if(linked&&!state.linked)throw new AccountSaveError('device-unlinked');
   const current=await client.query<{body:string;revision:string}>('SELECT body,revision FROM account_collections WHERE account_id=$1',[proof.accountId]);
   const row=current.rows[0];
   const result=await run(client,{deviceRevision:state.revision,linked:state.linked,account:row?{collection:decode(row.body),revision:Number(row.revision)}:null});
   await options.beforeAccountCommit?.(operation,proof.accountId,device);
   return result;
  },lock);
 }
 async function deviceCollection(client:pg.PoolClient,device:string):Promise<AccountCollection> {
  const rows=await client.query<{key:string;body:string|null}>('SELECT key,body FROM docs WHERE device_id=$1',[device]);
  const out=normalizeCollection(rows.rows.map(r=>({key:r.key,body:r.body===null?null:JSON.parse(r.body),updatedAt:0})));
  if(!out)throw new Error('invalid stored device collection');return out;
 }
 async function snapshots(client:pg.PoolClient,id:string):Promise<AccountSnapshot[]> {
  const rows=await client.query<{id:string;name:string;body:string;revision:string}>('SELECT id,name,body,revision FROM account_snapshots WHERE account_id=$1 ORDER BY id',[id]);
  return rows.rows.map(r=>({id:r.id,name:r.name,collection:decode(r.body),revision:Number(r.revision)}));
 }
 async function preserve(client:pg.PoolClient,id:string,revision:number,candidates:[string,AccountCollection][],limits:AccountSaveLimits):Promise<void> {
  const existing=await snapshots(client,id);const next=[...existing];const seen=new Set(existing.map(s=>JSON.stringify(s.collection)));
  for(const [name,collection] of candidates){const body=JSON.stringify(collection);if(seen.has(body))continue;seen.add(body);next.push({id:randomUUID(),name:`${name} before revision ${revision}`,collection,revision});}
  checkSnapshotQuota(next,limits);
  for(const snapshot of next.slice(existing.length))await client.query('INSERT INTO account_snapshots(id,account_id,name,body,revision) VALUES($1,$2,$3,$4,$5)',[snapshot.id,id,snapshot.name,JSON.stringify(snapshot.collection),snapshot.revision]);
 }
 async function put(client:pg.PoolClient,id:string,collection:AccountCollection,revision:number):Promise<AccountSave> {
  await client.query('INSERT INTO account_collections(account_id,body,revision) VALUES($1,$2,$3) ON CONFLICT(account_id) DO UPDATE SET body=excluded.body,revision=excluded.revision',[id,JSON.stringify(collection),revision]);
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
   const docs=await deviceCollection(client,device);const chosen=selection.choice==='local'?selection.local:selection.choice==='device'?docs:state.account?.collection;
   if(!chosen)throw new AccountSaveError('invalid-choice');checkCollectionQuota(chosen,limits);
   const candidates:[string,AccountCollection][]=[['device',docs]];if(state.account)candidates.push(['account',state.account.collection]);
   // Choosing the account keeps local data out of the account: only the local choice archives local saves.
   if(selection.choice==='local'){candidates.unshift(['local',selection.local]);for(const backup of selection.localBackups??[]) {checkCollectionQuota(backup,limits);candidates.push(['local',backup]);}}
   await preserve(client,proof.accountId,revision,candidates,limits);
   const result=await put(client,proof.accountId,chosen,revision+1);
   await client.query('UPDATE devices SET account_id=$2 WHERE id=$1',[device,proof.accountId]);return result;
  });},
  write(proof,device,collection,revision,limits){return transaction(proof,device,'write',true,async(client,state)=>{
   if(!state.account)throw new AccountSaveError('conflict');assertRevision(state.account.revision,revision);checkCollectionQuota(collection,limits);return put(client,proof.accountId,collection,revision+1);
  });},
  snapshots(proof,device){return transaction(proof,device,'snapshots',true,client=>snapshots(client,proof.accountId));},
  restore(proof,device,snapshotId,revision,local,limits){return transaction(proof,device,'restore',true,async(client,state)=>{
   if(!state.account)throw new AccountSaveError('conflict');assertRevision(state.account.revision,revision);
   const snapshot=(await snapshots(client,proof.accountId)).find(s=>s.id===snapshotId);if(!snapshot)throw new AccountSaveError('not-found');checkCollectionQuota(snapshot.collection,limits);
   await preserve(client,proof.accountId,revision,[['local',local],['account',state.account.collection]],limits);
   return put(client,proof.accountId,snapshot.collection,revision+1);
  });},
 };
}
