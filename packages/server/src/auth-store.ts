import { memoryAccountNumbers, type TagDraw } from './account-numbers';
import type { AdminStats } from '@wobble/shared';
import { adminAccountPage, compareAdminAccounts, type AdminAccountCursor, type AdminAccountName } from './admin-accounts';
import type { AdminAccounts } from '@wobble/shared';
import { inWindow, seriesStart, utcDay } from './admin-store';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { AccountProof } from './account-save-store';
import { AccountSaveError } from './account-save-store';
import { CloudUnavailableError } from './store';
import type { MemoryDeletionAuth } from './deletion-store';
/** Compares two stored or computed hashes in constant time. */
export const sameHash=(a:string,b:string):boolean=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
export interface Account { accountId:string; isAdmin:boolean; email:string }
/** Only the redemption that changes an inactive account to active reports true. */
export interface AccountSignIn extends Account { firstActivation:boolean }
export interface LoginGrant { hash:string; email:string; accountId:string|null; expiresAt:number; authEpoch?:number; requestHash:string;
 /** Keyed hash of the 6-digit code that completes this grant; absent on a grant that only has a link. */
 codeHash?:string }
/** Outcome of charging one guess against the code of the login request with this binding hash. */
export type CodeAttempt =
 /** The guess was counted. The caller compares `codeHash` and then redeems `tokenHash`. */
 | { status:'counted'; tokenHash:string; codeHash:string; attempts:number }
 /** The request already used all its guesses; nothing was counted. */
 | { status:'locked' }
 /** No live grant with a code for this binding: expired, used, or never issued. */
 | { status:'none' };
/** Outcome of one confirmation of "sign out other devices" (#2649). A refusal ends no session. */
export type SignOutOthers =
 /** Every other session of the account ended with this call. */
 | 'done'
 /** This code already did so (the first answer was most likely lost): nothing ended now, so a session begun since stays. */
 | 'repeated'
 | 'wrong-code'
 /** The code used all its guesses. */
 | 'locked'
 /** No live code for this session: expired, replaced or never asked for. */
 | 'expired'
 /** The initiating session is not live any more. */
 | 'unauthorized';
export interface SessionInput { hash:string; csrfHash:string; now:number; requestHash:string; idleMs:number; absoluteMs:number; clock?:()=>number;
 /** How long a redeemed link may be retried by the same browser, when the response with the session was lost. 0 or absent: single use. */
 retryMs?:number }
export interface AuthSession extends Account { csrfHash:string }
/** A gap of this length since the last-online value starts a new visit: the old value becomes the previous visit. */
export const VISIT_GAP_MS=30*60_000;
/** The last-online value is written at most this often per account. */
export const LAST_ONLINE_WRITE_MS=5*60_000;
/** What the server keeps of an account's use. `previousVisit` is `null` until a second visit begins. */
export interface Activity { lastOnline:number; previousVisit:number|null }
export interface AuthStore {
 /** Assigns a fixed number to an activated account only; null when missing or inactive. */
 ensureTag(accountId:string):Promise<number|null>;
 accountsPage(cursor:AdminAccountCursor|null):Promise<Omit<AdminAccounts,'asOf'>>;
 stats(now:number):Promise<AdminStats['accounts']>;
 /** Activations per UTC day of the admin series up to `now`; days without one and unknown creation dates are absent. */
 accountsPerDay(now:number):Promise<Array<{day:string;accounts:number}>>;
 issue(grant:LoginGrant,now:number):Promise<void>;
 accountByEmail(email:string):Promise<Account|null>;
 redeem(hash:string,session:SessionInput,replacedHash?:string):Promise<AccountSignIn|null>;
 /** Counts one guess against the login request bound to this browser, atomically, and returns what is needed to check it. */
 attemptCode(requestHash:string,now:number,maxAttempts:number):Promise<CodeAttempt>;
 /** A live grant exists for this token hash, whatever browser it is bound to; tells a wrong browser from an expired link. */
 hasGrant(hash:string,now:number):Promise<boolean>;
 /** Deletes expired links, codes and sessions and the accounts that were never activated and have no open link. */
 purgeExpired(now:number):Promise<void>;
 /** Checks expiry and optionally extends the idle deadline. Passive heartbeats pass `refreshIdle=false`. */
 session(hash:string,now:number,idleMs:number,clock?:()=>number,refreshIdle?:boolean):Promise<AuthSession|null>;
 revoke(hash:string):Promise<void>;
 /** Records that the account is in use at `at` (sign-in, session load, heartbeat). Writes at most once per `LAST_ONLINE_WRITE_MS`; a gap of `VISIT_GAP_MS` or more moves the old value to `previousVisit`. `null` for an account that does not exist. */
 touch(accountId:string,at:number):Promise<Activity|null>;
 setRole(accountId:string,isAdmin:boolean):Promise<boolean>;
 issueDeletion(hash:string,proof:AccountProof,expiresAt:number):Promise<string|null>;
 /** Keeps the one open sign-out code of this session (a new one replaces it) and returns the account's address; null without a live session. */
 issueSignOutOthers(proof:AccountProof,codeHash:string,expiresAt:number):Promise<string|null>;
 /** Checks the code and ends every other session of the account in one step, serialised with logins. The used code stays as a receipt until it expires. */
 signOutOthers(proof:AccountProof,codeHash:string,maxAttempts:number):Promise<SignOutOthers>;
}
/** Construction-only capabilities shared with the memory document store, never part of `AuthStore`. */
export interface MemoryAuthState {
 auth:AuthStore;
 isSessionLive(hash:string,accountId:string,now:number):boolean;
 deletion:MemoryDeletionAuth;
 /** The player number the account already has; never gives one out. */
 numberOf(accountId:string):number|null;
}
/** An auth-only store. Paired auth/document callers use `memoryWorld()` instead. */
export const AUTH_PURGE_INTERVAL_MS = 60 * 60 * 1000;
/** Purges once now and then every hour: without it, expired sign-in data waits for the next sign-in of anybody. Returns the stop function. */
export function startAuthPurge(store:Pick<AuthStore,'purgeExpired'>,now:()=>number=Date.now,onError:(error:unknown)=>void=console.error):()=>void {
 const run=():void=>{void store.purgeExpired(now()).catch(onError);};
 run();
 const timer=setInterval(run,AUTH_PURGE_INTERVAL_MS);
 timer.unref();
 return ()=>clearInterval(timer);
}
export function memoryAuthStore(deviceCount:(accountId:string)=>number=()=>0,drawTag?:TagDraw):AuthStore {
 return memoryAuthState(deviceCount,drawTag).auth;
}
/** Account-page sources read linked-device counts and published board names from the same memory world. */
export function memoryAuthState(deviceCount:(accountId:string)=>number,drawTag?:TagDraw,publishedName:(accountId:string)=>AdminAccountName=()=>({})):MemoryAuthState {
 const numbers=memoryAccountNumbers(drawTag);
 const accounts=new Map<string,Account>();const epochs=new Map<string,number>();const grants=new Map<string,LoginGrant & {accountId:string;authEpoch:number;codeAttempts:number}>();const activated=new Set<string>();const createdAt=new Map<string,number>();
 const sessions=new Map<string,{accountId:string;csrfHash:string;idleAt:number;absoluteAt:number}>();
 const deletionGrants=new Map<string,{accountId:string;sessionHash:string;epoch:number;expiresAt:number}>();
 /** Session hash -> its open sign-out code; `done` marks the receipt. */
 const signOutCodes=new Map<string,{accountId:string;codeHash:string;attempts:number;epoch:number;expiresAt:number;done:boolean}>();
 const redeemed=new Map<string,{requestHash:string;accountId:string;sessionHash:string;until:number}>();
 const lastOnline=new Map<string,number>();const previousVisit=new Map<string,number>();const fenced=new Set<string>();let pending:Promise<void>|undefined;
 const accountOf=(id:string)=>[...accounts.values()].find(a=>a.accountId===id&&activated.has(id));
 const live=(hash:string,id:string,now:number)=>{const s=sessions.get(hash);return !!s&&s.accountId===id&&s.idleAt>now&&s.absoluteAt>now&&!!accountOf(id)&&!fenced.has(id);};
 function cleanup(now:number):void {
  for(const [k,g] of grants)if(g.expiresAt<=now)grants.delete(k);
  for(const [email,a]of accounts)if(!activated.has(a.accountId)&&![...grants.values()].some(g=>g.accountId===a.accountId)){accounts.delete(email);epochs.delete(a.accountId);}
  for(const [k,s] of sessions)if(s.idleAt<=now||s.absoluteAt<=now)sessions.delete(k);
  for(const [k,r] of redeemed)if(r.until<=now)redeemed.delete(k);
  for(const [k,g] of deletionGrants)if(g.expiresAt<=now||!sessions.has(g.sessionHash))deletionGrants.delete(k);
  for(const [k,g] of signOutCodes)if(g.expiresAt<=now||!sessions.has(k))signOutCodes.delete(k);
 }
 function purge(id:string):void {
  const entry=[...accounts].find(([,a])=>a.accountId===id);const email=entry?.[0];
  for(const [k,g] of grants)if(g.accountId===id||(email!==undefined&&g.email===email))grants.delete(k);
  for(const [k,s] of sessions)if(s.accountId===id)sessions.delete(k);
  for(const [k,r] of redeemed)if(r.accountId===id)redeemed.delete(k);
  for(const [k,g] of deletionGrants)if(g.accountId===id)deletionGrants.delete(k);
  for(const [k,g] of signOutCodes)if(g.accountId===id)signOutCodes.delete(k);
  numbers.retire(id);
  if(email!==undefined)accounts.delete(email);epochs.delete(id);activated.delete(id);createdAt.delete(id);lastOnline.delete(id);previousVisit.delete(id);fenced.delete(id);
 }
 const memoryDeletion:MemoryDeletionAuth={
  wait:()=>pending,purge,fenced:id=>fenced.has(id),
  async run(proof,grantHash,work){
   if(pending)await pending;
   const entry=[...accounts].find(([,a])=>a.accountId===proof.accountId);const grant=deletionGrants.get(grantHash);
   if(!entry||!live(proof.sessionHash,proof.accountId,proof.now()))throw new AccountSaveError('unauthorized');
   if(!grant||grant.accountId!==proof.accountId||grant.sessionHash!==proof.sessionHash||grant.epoch!==(epochs.get(proof.accountId)??0)||grant.expiresAt<=proof.now())throw new AccountSaveError('invalid-choice');
   let release!:()=>void;pending=new Promise<void>(r=>{release=r;});fenced.add(proof.accountId);deletionGrants.delete(grantHash);
   try{await work(entry[0]);purge(proof.accountId);}finally{pending=undefined;release();}
  },
 };
 const auth:AuthStore={
  async ensureTag(id){if(pending)await pending;return !fenced.has(id)&&accountOf(id)?numbers.ensure(id):null;},
  async accountsPage(cursor){
   if(pending)await pending;
   const rows=[...activated].filter(id=>!fenced.has(id)).map(accountId=>({accountId,lastOnlineAt:lastOnline.has(accountId)?new Date(lastOnline.get(accountId)!).toISOString():null}));
   const page=adminAccountPage(rows.filter(row=>!cursor||compareAdminAccounts(row,cursor)>0).sort(compareAdminAccounts));
   return {...page,accounts:page.accounts.map(a=>({...a,deviceCount:deviceCount(a.accountId),...publishedName(a.accountId)}))};
  },
  async stats(now){
   const dates=[...activated].filter(id=>!fenced.has(id)).map(id=>createdAt.get(id));
   return {total:dates.length,new7Days:dates.filter(at=>at!==undefined&&inWindow(at,now,7)).length,new30Days:dates.filter(at=>at!==undefined&&inWindow(at,now,30)).length,unknownCreatedAt:dates.filter(at=>at===undefined).length};
  },
  async accountsPerDay(now){
   const days=new Map<string,number>();
   for(const id of activated){const at=createdAt.get(id);if(fenced.has(id)||at===undefined||at<seriesStart(now)||at>now)continue;days.set(utcDay(at),(days.get(utcDay(at))??0)+1);}
   return [...days].map(([day,accounts])=>({day,accounts}));
  },
  async accountByEmail(email){const a=accounts.get(email);return a&&activated.has(a.accountId)?{...a}:null;},
  async issue(g,now){
   if(pending)await pending;cleanup(now);let a=accounts.get(g.email);
   if(!g.requestHash)throw new Error('login grant needs a requestHash');
   if(a&&fenced.has(a.accountId))throw new CloudUnavailableError();
   if(g.accountId&&a?.accountId!==g.accountId)throw new CloudUnavailableError();
   if(!a){a={accountId:randomUUID(),isAdmin:false,email:g.email};accounts.set(g.email,a);epochs.set(a.accountId,0);}
   grants.set(g.hash,{...g,accountId:a.accountId,authEpoch:epochs.get(a.accountId)??0,codeAttempts:0});
  },
  async hasGrant(hash,now){if(pending)await pending;cleanup(now);return grants.has(hash);},
  async purgeExpired(now){if(pending)await pending;cleanup(now);},
  async attemptCode(requestHash,now,maxAttempts){
   if(pending)await pending;cleanup(now);
   // Synchronous from lookup to increment: no other call can interleave, so the limit cannot be overrun.
   const live=[...grants].filter(([,g])=>g.requestHash===requestHash&&g.codeHash!==undefined).sort((a,b)=>b[1].expiresAt-a[1].expiresAt);
   const entry=live[0];if(!entry)return {status:'none'};
   const [tokenHash,g]=entry;if(g.codeAttempts>=maxAttempts)return {status:'locked'};
   g.codeAttempts++;return {status:'counted',tokenHash,codeHash:g.codeHash!,attempts:g.codeAttempts};
  },
  async redeem(hash,s,replaced){
   if(pending)await pending;if(!s.requestHash)throw new Error('redeem needs a requestHash');const at=s.clock?.()??s.now;cleanup(at);const grant=grants.get(hash);
   if(!grant){
    // A retry of a link this browser already redeemed: its first session is still live, so the response was most likely lost.
    const r=redeemed.get(hash);if(!r||r.requestHash!==s.requestHash||!live(r.sessionHash,r.accountId,at))return null;
    const a=accountOf(r.accountId);if(!a)return null;
    // The first session stays: two retries in flight must not invalidate each other's cookie. It is also the anchor, so a logout ends retries.
    if(replaced)sessions.delete(replaced);
    sessions.set(s.hash,{accountId:a.accountId,csrfHash:s.csrfHash,idleAt:at+s.idleMs,absoluteAt:at+s.absoluteMs});return {...a,firstActivation:false};
   }
   if(grant.requestHash!==s.requestHash)return null;
   const a=accounts.get(grant.email);if(a&&fenced.has(a.accountId))throw new CloudUnavailableError();
   grants.delete(hash);if(!a||a.accountId!==grant.accountId||grant.authEpoch!==(epochs.get(grant.accountId)??0))return null;
   const firstActivation=!activated.has(a.accountId);
   if(firstActivation)createdAt.set(a.accountId,at);activated.add(a.accountId);
   if(replaced)sessions.delete(replaced);
   sessions.set(s.hash,{accountId:a.accountId,csrfHash:s.csrfHash,idleAt:at+s.idleMs,absoluteAt:at+s.absoluteMs});
   if(s.retryMs)redeemed.set(hash,{requestHash:s.requestHash,accountId:a.accountId,sessionHash:s.hash,until:at+s.retryMs});return {...a,firstActivation};
  },
  async session(hash,now,idleMs,clock,refreshIdle=true){
   now=clock?.()??now;cleanup(now);const s=sessions.get(hash);if(!s)return null;if(fenced.has(s.accountId))throw new CloudUnavailableError();
   const a=accountOf(s.accountId);if(!a)return null;if(refreshIdle)s.idleAt=Math.min(now+idleMs,s.absoluteAt);return {...a,csrfHash:s.csrfHash};
  },
  async touch(id,at){
   if(pending)await pending;if(fenced.has(id)||!accountOf(id))return null;
   const last=lastOnline.get(id);
   if(last===undefined)lastOnline.set(id,at);
   else if(at-last>=VISIT_GAP_MS){previousVisit.set(id,last);lastOnline.set(id,at);}
   else if(at-last>=LAST_ONLINE_WRITE_MS)lastOnline.set(id,at);
   return {lastOnline:lastOnline.get(id)!,previousVisit:previousVisit.get(id)??null};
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
  async issueSignOutOthers(proof,codeHash,expiresAt){
   if(pending)await pending;cleanup(proof.now());if(fenced.has(proof.accountId))throw new CloudUnavailableError();
   if(!live(proof.sessionHash,proof.accountId,proof.now()))return null;
   signOutCodes.set(proof.sessionHash,{accountId:proof.accountId,codeHash,attempts:0,epoch:epochs.get(proof.accountId)??0,expiresAt,done:false});
   return accountOf(proof.accountId)!.email;
  },
  async signOutOthers(proof,codeHash,maxAttempts){
   if(pending)await pending;cleanup(proof.now());if(fenced.has(proof.accountId))throw new CloudUnavailableError();
   // Synchronous from here on: no login or second confirmation can interleave.
   if(!live(proof.sessionHash,proof.accountId,proof.now()))return 'unauthorized';
   const g=signOutCodes.get(proof.sessionHash);if(!g||g.epoch!==(epochs.get(proof.accountId)??0))return 'expired';
   if(g.attempts>=maxAttempts)return 'locked';
   if(!sameHash(g.codeHash,codeHash))return ++g.attempts>=maxAttempts?'locked':'wrong-code';
   if(g.done)return 'repeated';
   for(const [k,s] of sessions)if(s.accountId===proof.accountId&&k!==proof.sessionHash)sessions.delete(k);
   for(const [k,r] of redeemed)if(r.accountId===proof.accountId)redeemed.delete(k);
   g.done=true;return 'done';
  },
 };
 return {auth,isSessionLive:live,deletion:memoryDeletion,numberOf:id=>numbers.get(id)};
}
