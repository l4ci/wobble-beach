import type pg from 'pg';
import { withAccountTransaction } from './pg-account-transaction';
import { firstWinImports } from './ledger';
import { lockBalances, pairKey } from './pg-ledger';
import { bindReferral } from './pg-referral-store';
import type { ReferralConfig } from './config';
import { carryOutfits, normalizeCollection, type AccountCollection, type AccountSave, type AccountSaveKnown, type AccountSavePoll } from '@wobble/shared';
import { AccountSaveError, adoptAccountBases, fencedNoChange, nextAccountBases, assertRevision, checkCollectionQuota, type AccountBases, type AccountProof, type AccountSaveStore } from './account-save-store';

/** `referral`: the invite reward's config (#1703), for the binding at a device's first link; default `DEFAULT_REFERRAL_CONFIG`. */
export interface AccountTransactionOptions { beforeAccountCommit?: (operation:string,accountId:string,deviceId:string)=>Promise<void>; referral?: ReferralConfig }
interface Locked { deviceRevision:number; linked:boolean; account:AccountSave|null; bases:AccountBases }
function decode(body:string):AccountCollection {const out=normalizeCollection(JSON.parse(body) as unknown);if(!out)throw new Error('invalid stored account collection');return out;}
/** Import receipts share settlement's balance locks: another seat can settle this account under KEY SHARE while its save
 * holds NO KEY UPDATE. Without these locks a skipped receipt insert could still leave a computed +100 balance behind. */
async function importFirstWins(client: pg.PoolClient, accountId: string, collection: AccountCollection, at: number): Promise<void> {
 const entries=firstWinImports(accountId,collection,at);if(!entries.length)return;
 const pairs=entries.map(e=>[accountId,e.profileId] as const),fresh=await lockBalances(client,pairs,at);
 for(const e of entries)await client.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,'first-win',0,0,$4,$5) ON CONFLICT DO NOTHING",[accountId,e.profileId,e.ticketId,e.economyVersion,at]);
 // A receipt changes no balance. Remove only rows this import created, never an existing balance.
 for(const [a,p]of pairs)if(fresh.has(pairKey(a,p)))await client.query('DELETE FROM ledger_balances WHERE account_id=$1 AND profile_id=$2',[a,p]);
}
export function pgAccountSaves(pool:pg.Pool,options:AccountTransactionOptions={}):AccountSaveStore {
 async function transaction<T>(proof:AccountProof,device:string,operation:string,linked:boolean,run:(client:pg.PoolClient,locked:Locked)=>Promise<T>,lock:'update'|'share'='update'):Promise<T> {
  return withAccountTransaction(pool,proof,device,async(client,state)=>{
   if(linked&&!state.linked)throw new AccountSaveError('device-unlinked');
   const current=await client.query<{body:string;revision:string;growth_base:string|null}>('SELECT body,revision,growth_base FROM account_collections WHERE account_id=$1',[proof.accountId]);
   const row=current.rows[0];
   const result=await run(client,{deviceRevision:state.revision,linked:state.linked,account:row?{collection:decode(row.body),revision:Number(row.revision)}:null,bases:row?.growth_base?JSON.parse(row.growth_base) as AccountBases:{}});
   await options.beforeAccountCommit?.(operation,proof.accountId,device);
   return result;
  },lock);
 }
 async function deviceCollection(client:pg.PoolClient,device:string):Promise<AccountCollection> {
  const rows=await client.query<{key:string;body:string|null}>('SELECT key,body FROM docs WHERE device_id=$1',[device]);
  const out=normalizeCollection(rows.rows.map(r=>({key:r.key,body:r.body===null?null:JSON.parse(r.body),updatedAt:0})));
  if(!out)throw new Error('invalid stored device collection');return out;
 }
 async function put(client:pg.PoolClient,id:string,collection:AccountCollection,revision:number,bases:AccountBases):Promise<AccountSave> {
  await client.query('INSERT INTO account_collections(account_id,body,revision,growth_base) VALUES($1,$2,$3,$4) ON CONFLICT(account_id) DO UPDATE SET body=excluded.body,revision=excluded.revision,growth_base=excluded.growth_base',[id,JSON.stringify(collection),revision,JSON.stringify(bases)]);
  return {collection,revision};
 }
 return {
  authorize(proof,device){return withAccountTransaction(pool,proof,device,async()=>{},'share');},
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
  select(proof,device,selection,limits,fence){return transaction(proof,device,'select',false,async(client,state)=>{
   const revision=state.account?.revision??0;assertRevision(revision,selection.accountRevision);assertRevision(state.deviceRevision,selection.deviceRevision);
   if(state.linked&&selection.choice==='local')throw new AccountSaveError('invalid-choice');
   const picked=selection.choice==='local'?carryOutfits(selection.local,state.account?.collection??[]):state.account?.collection;
   if(!picked)throw new AccountSaveError('invalid-choice');const chosen=fence?fence(picked):picked;checkCollectionQuota(chosen,limits);
   const bases=selection.choice==='local'?adoptAccountBases(chosen,proof.now()):state.bases;
   if(selection.choice==='local')await importFirstWins(client,proof.accountId,chosen,proof.now());
   const result=await put(client,proof.accountId,chosen,revision+1,bases);
   // Invite friends (#1703): the device's pending code binds (a new account only) and is cleared, before the device joins.
   await bindReferral(client,device,proof.accountId,proof.now(),options.referral);
   // One online save: the guest docs of the joining device are not kept beside the account, whichever save won.
   await client.query('DELETE FROM docs WHERE device_id=$1',[device]);
   await client.query('UPDATE devices SET account_id=$2 WHERE id=$1',[device,proof.accountId]);return result;
  });},
  write(proof,device,sent,revision,limits,fence){return transaction(proof,device,'write',true,async(client,state)=>{
   if(!state.account)throw new AccountSaveError('conflict');assertRevision(state.account.revision,revision);const known=carryOutfits(sent,state.account.collection),collection=fence?fence(known):known;
   if(fencedNoChange(fence,collection,state.account.collection))return state.account;
   checkCollectionQuota(collection,limits);const bases=nextAccountBases(state.bases,collection,proof.now());return put(client,proof.accountId,collection,revision+1,bases);
  });},
 };
}
