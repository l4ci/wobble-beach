import { randomUUID } from 'node:crypto';
import type { AccountProof } from './account-save-store';
import { AccountSaveError } from './account-save-store';
import { CloudUnavailableError } from './store';
import type { MemoryDeletionAuth } from './deletion-store';
export interface Account { accountId:string; isAdmin:boolean }
export interface LoginGrant { hash:string; email:string; accountId:string|null; expiresAt:number; authEpoch?:number }
export interface SessionInput { hash:string; csrfHash:string; now:number; idleMs:number; absoluteMs:number; clock?:()=>number }
export interface AuthSession extends Account { csrfHash:string }
export interface AuthStore {
 isSessionLive?(hash:string,accountId:string,now:number):boolean;
 memoryDeletion?:MemoryDeletionAuth;
 issue(grant:LoginGrant,now:number):Promise<void>;
 accountByEmail(email:string):Promise<Account|null>;
 redeem(hash:string,session:SessionInput,replacedHash?:string):Promise<Account|null>;
 session(hash:string,now:number,idleMs:number,clock?:()=>number):Promise<AuthSession|null>;
 revoke(hash:string):Promise<void>;
 setRole(accountId:string,isAdmin:boolean):Promise<boolean>;
 issueDeletion(hash:string,proof:AccountProof,expiresAt:number):Promise<string|null>;
}
export function memoryAuthStore():AuthStore {
 const accounts=new Map<string,Account>();const epochs=new Map<string,number>();const grants=new Map<string,LoginGrant>();
 const sessions=new Map<string,{accountId:string;csrfHash:string;idleAt:number;absoluteAt:number}>();
 const deletionGrants=new Map<string,{accountId:string;sessionHash:string;epoch:number;expiresAt:number}>();
 const fenced=new Set<string>();let pending:Promise<void>|undefined;
 const accountOf=(id:string)=>[...accounts.values()].find(a=>a.accountId===id);
 const live=(hash:string,id:string,now:number)=>{const s=sessions.get(hash);return !!s&&s.accountId===id&&s.idleAt>now&&s.absoluteAt>now&&!!accountOf(id)&&!fenced.has(id);};
 function cleanup(now:number):void {
  for(const [k,g] of grants)if(g.expiresAt<=now)grants.delete(k);
  for(const [k,s] of sessions)if(s.idleAt<=now||s.absoluteAt<=now)sessions.delete(k);
  for(const [k,g] of deletionGrants)if(g.expiresAt<=now||!sessions.has(g.sessionHash))deletionGrants.delete(k);
 }
 function purge(id:string):void {
  const entry=[...accounts].find(([,a])=>a.accountId===id);const email=entry?.[0];
  for(const [k,g] of grants)if(g.accountId===id||(email!==undefined&&g.email===email))grants.delete(k);
  for(const [k,s] of sessions)if(s.accountId===id)sessions.delete(k);
  for(const [k,g] of deletionGrants)if(g.accountId===id)deletionGrants.delete(k);
  if(email!==undefined)accounts.delete(email);epochs.delete(id);fenced.delete(id);
 }
 const memoryDeletion:MemoryDeletionAuth={
  wait:()=>pending,purge,
  async run(proof,grantHash,work){
   if(pending)await pending;
   const entry=[...accounts].find(([,a])=>a.accountId===proof.accountId);const grant=deletionGrants.get(grantHash);
   if(!entry||!live(proof.sessionHash,proof.accountId,proof.now()))throw new AccountSaveError('unauthorized');
   if(!grant||grant.accountId!==proof.accountId||grant.sessionHash!==proof.sessionHash||grant.epoch!==(epochs.get(proof.accountId)??0)||grant.expiresAt<=proof.now())throw new AccountSaveError('invalid-choice');
   let release!:()=>void;pending=new Promise<void>(r=>{release=r;});fenced.add(proof.accountId);deletionGrants.delete(grantHash);
   try{await work(entry[0]);purge(proof.accountId);}finally{pending=undefined;release();}
  },
 };
 return {
  memoryDeletion,isSessionLive:live,
  async accountByEmail(email){const a=accounts.get(email);return a?{...a}:null;},
  async issue(g,now){
   if(pending)await pending;cleanup(now);const a=accounts.get(g.email);
   if(a&&fenced.has(a.accountId))throw new CloudUnavailableError();
   if(g.accountId&&a?.accountId!==g.accountId)throw new CloudUnavailableError();
   grants.set(g.hash,{...g,accountId:a?.accountId??null,authEpoch:a?epochs.get(a.accountId)??0:undefined});
  },
  async redeem(hash,s,replaced){
   if(pending)await pending;const at=s.clock?.()??s.now;cleanup(at);const grant=grants.get(hash);if(!grant)return null;
   let a=accounts.get(grant.email);if(a&&fenced.has(a.accountId))throw new CloudUnavailableError();
   grants.delete(hash);if(grant.accountId&&(a?.accountId!==grant.accountId||grant.authEpoch!==(epochs.get(grant.accountId)??0)))return null;
   if(!a){a={accountId:randomUUID(),isAdmin:false};accounts.set(grant.email,a);epochs.set(a.accountId,0);}
   for(const g of grants.values())if(g.email===grant.email&&!g.accountId){g.accountId=a.accountId;g.authEpoch=epochs.get(a.accountId)??0;}
   if(replaced)sessions.delete(replaced);
   sessions.set(s.hash,{accountId:a.accountId,csrfHash:s.csrfHash,idleAt:at+s.idleMs,absoluteAt:at+s.absoluteMs});return {...a};
  },
  async session(hash,now,idleMs,clock){
   now=clock?.()??now;cleanup(now);const s=sessions.get(hash);if(!s)return null;if(fenced.has(s.accountId))throw new CloudUnavailableError();
   const a=accountOf(s.accountId);if(!a)return null;s.idleAt=Math.min(now+idleMs,s.absoluteAt);return {...a,csrfHash:s.csrfHash};
  },
  async revoke(hash){if(pending)await pending;sessions.delete(hash);for(const [k,g]of deletionGrants)if(g.sessionHash===hash)deletionGrants.delete(k);},
  async setRole(id,isAdmin){if(pending)await pending;if(fenced.has(id))throw new CloudUnavailableError();const a=accountOf(id);if(!a)return false;
   if(a.isAdmin!==isAdmin){a.isAdmin=isAdmin;epochs.set(id,(epochs.get(id)??0)+1);for(const [k,s]of sessions)if(s.accountId===id)sessions.delete(k);}return true;
  },
  async issueDeletion(hash,proof,expiresAt){
   if(pending)await pending;cleanup(proof.now());if(fenced.has(proof.accountId))throw new CloudUnavailableError();
   if(!live(proof.sessionHash,proof.accountId,proof.now()))return null;
   const entry=[...accounts].find(([,a])=>a.accountId===proof.accountId)!;
   deletionGrants.set(hash,{accountId:proof.accountId,sessionHash:proof.sessionHash,epoch:epochs.get(proof.accountId)??0,expiresAt});return entry[0];
  },
 };
}
