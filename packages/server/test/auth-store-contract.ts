import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import type { TagDraw } from '../src/account-numbers';
import type { AuthStore, SessionInput } from '../src/auth-store';
import type { AccountDeletionStore } from '../src/deletion-store';
export function authStoreContract(name:string,make:(draw?:TagDraw)=>Promise<AuthStore>,deletions:(store:AuthStore)=>AccountDeletionStore):void {
 contractSuite(`223 ${name} auth store parity`,()=>{
  const s=(hash:string,now=100):SessionInput=>({hash,now,csrfHash:'csrfhash',idleMs:100,absoluteMs:250,requestHash:'r'});
  it('purges expired links and sessions without a new sign-in (#3157)',async()=>{
   const store=await make();
   await store.issue({hash:'used',email:'used@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
   await store.issue({hash:'open',email:'open@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
   expect(await store.redeem('used',s('session'))).not.toBeNull();
   await store.purgeExpired(150);
   expect(await store.hasGrant('open',100)).toBe(true);
   expect(await store.session('session',150,100)).not.toBeNull();
   await store.purgeExpired(1000);
   // Asked with an earlier time than the purge, so only the purge can have removed them.
   expect(await store.hasGrant('open',100)).toBe(false);
   expect(await store.session('session',160,100)).toBeNull();
  });
  it('ensures one immutable number for activated accounts across parallel loads and later sign-ins',async()=>{
   const store=await make();
   expect(await store.ensureTag('00000000-0000-4000-8000-000000000000')).toBeNull();
   await store.issue({hash:'tag-first',email:'tag@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
   const account=(await store.redeem('tag-first',s('tag-session')))!;
   // Activation can precede the new API: ensure on reply repairs a missing row.
   const tags=await Promise.all([store.ensureTag(account.accountId),store.ensureTag(account.accountId)]);
   expect(tags[0]).toEqual(expect.any(Number));expect(tags[0]).toBeGreaterThanOrEqual(1000);expect(tags[0]).toBeLessThanOrEqual(9999);expect(tags[1]).toBe(tags[0]);
   await store.issue({hash:'tag-later',email:account.email,accountId:account.accountId,expiresAt:200,requestHash:'r'},100);
   await store.redeem('tag-later',s('tag-later-session'));
   expect(await store.ensureTag(account.accountId)).toBe(tags[0]);
  });
  it('does not reuse a deleted account number, including when the draw collides with it',async()=>{
   const draws=[4821,4821,5923];const store=await make(()=>draws.shift()!);
   const activate=async(email:string)=>{
    await store.issue({hash:email,email,accountId:null,expiresAt:200,requestHash:'r'},100);
    return (await store.redeem(email,s(email)))!;
   };
   const first=await activate('tag-old@example.com');expect(await store.ensureTag(first.accountId)).toBe(4821);
   const proof={accountId:first.accountId,sessionHash:first.email,now:()=>100};
   await store.issueDeletion('tag-delete',proof,200);
   await deletions(store).delete(proof,'tag-delete',{read:async()=>[],append:async()=>{}});
   expect(await store.ensureTag(first.accountId)).toBeNull();
   const second=await activate('tag-old@example.com');expect(await store.ensureTag(second.accountId)).toBe(5923);
  });
  it('signals first activation once across concurrent grants, retries and later sign-ins',async()=>{
   const store=await make();
   for(const hash of ['g1','g2'])await store.issue({hash,email:'new@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
   const results=await Promise.all(['g1','g2'].map((hash,i)=>store.redeem(hash,{...s(`first-${i}`),retryMs:50})));
   expect(results.map(a=>a?.firstActivation).sort()).toEqual([false,true]);
   expect((await store.redeem('g1',{...s('retry'),retryMs:50}))?.firstActivation).toBe(false);
   const account=await store.accountByEmail('new@example.com');
   expect(account).not.toHaveProperty('firstActivation');
   expect(await store.session('first-0',100,100)).not.toHaveProperty('firstActivation');
   await store.issue({hash:'later',email:'new@example.com',accountId:account!.accountId,expiresAt:200,requestHash:'r'},100);
   expect((await store.redeem('later',s('later')))?.firstActivation).toBe(false);
  });
  it('atomically consumes one hashed grant, keeps same account and rejects expiry',async()=>{
   const store=await make();await store.issue({hash:'grant',email:'p@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
   const results=await Promise.all([store.redeem('grant',s('s1')),store.redeem('grant',s('s2'))]);expect(results.filter(Boolean)).toHaveLength(1);
   const account=results.find(Boolean)!;await store.issue({hash:'grant2',email:'p@example.com',accountId:account.accountId,expiresAt:200,requestHash:'r'},100);
   expect(await store.redeem('grant2',s('s3'))).toEqual({...account,firstActivation:false});await store.issue({hash:'expired',email:'p@example.com',accountId:account.accountId,expiresAt:200,requestHash:'r'},100);expect(await store.redeem('expired',s('s4',200))).toBeNull();
  });
  it('rotates replaced sessions, enforces idle/absolute expiry, and revokes all sessions on privilege change',async()=>{
   const store=await make();await store.issue({hash:'grant',email:'p@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);const account=(await store.redeem('grant',s('s1')))!;
   await store.issue({hash:'grant2',email:'p@example.com',accountId:account.accountId,expiresAt:200,requestHash:'r'},100);await store.redeem('grant2',s('s2'),'s1');expect(await store.session('s1',100,100)).toBeNull();
   expect(await store.session('s2',190,100)).toMatchObject({accountId:account.accountId,isAdmin:account.isAdmin,email:account.email});expect(await store.session('s2',280,100)).toMatchObject({accountId:account.accountId});expect(await store.session('s2',350,100)).toBeNull();
   await store.issue({hash:'grant3',email:'p@example.com',accountId:account.accountId,expiresAt:500,requestHash:'r'},350);await store.redeem('grant3',s('s3',350));expect(await store.setRole(account.accountId,true)).toBe(true);expect(await store.session('s3',350,100)).toBeNull();expect((await store.accountByEmail('p@example.com'))?.isAdmin).toBe(true);
  });
  it('checks a session without refreshing its idle deadline when requested',async()=>{
   const store=await make();await store.issue({hash:'grant',email:'p@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
   const account=await store.redeem('grant',s('s1'));
   expect(await store.session('s1',190,100,undefined,false)).toMatchObject({accountId:account!.accountId});
   expect(await store.session('s1',200,100,undefined,false)).toBeNull();
  });
  describe('last online and previous visit',()=>{
   const MIN=60_000,T=1_000_000_000_000;
   const account=async(store:AuthStore,session=s('s1'))=>{await store.issue({hash:'g',email:'p@example.com',accountId:null,expiresAt:session.now+100,requestHash:'r'},session.now);return (await store.redeem('g',session))!;};
   it('starts empty for an unknown account and sets last-online on the first touch',async()=>{
    const store=await make();const a=await account(store);
    expect(await store.touch('00000000-0000-4000-8000-000000000000',T)).toBeNull();
    expect(await store.touch(a.accountId,T)).toEqual({lastOnline:T,previousVisit:null});
   });
   it('writes at most once per 5 minutes',async()=>{
    const store=await make();const a=await account(store);await store.touch(a.accountId,T);
    expect(await store.touch(a.accountId,T+4*MIN)).toEqual({lastOnline:T,previousVisit:null});
    expect(await store.touch(a.accountId,T+5*MIN)).toEqual({lastOnline:T+5*MIN,previousVisit:null});
   });
   it('moves the old last-online to previous-visit only after a gap of 30 minutes or more',async()=>{
    const store=await make();const a=await account(store);await store.touch(a.accountId,T);
    // A reload inside the visit (and a slow heartbeat chain) never changes previous-visit.
    expect(await store.touch(a.accountId,T+29*MIN)).toEqual({lastOnline:T+29*MIN,previousVisit:null});
    expect(await store.touch(a.accountId,T+58*MIN)).toEqual({lastOnline:T+58*MIN,previousVisit:null});
    expect(await store.touch(a.accountId,T+88*MIN)).toEqual({lastOnline:T+88*MIN,previousVisit:T+58*MIN});
    expect(await store.touch(a.accountId,T+90*MIN)).toEqual({lastOnline:T+88*MIN,previousVisit:T+58*MIN});
    expect(await store.touch(a.accountId,T+95*MIN)).toEqual({lastOnline:T+95*MIN,previousVisit:T+58*MIN});
   });
   it('keeps the values per account',async()=>{
    const store=await make();const a=await account(store);
    await store.issue({hash:'g9',email:'q@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);const b=(await store.redeem('g9',s('s9')))!;
    await store.touch(a.accountId,T);expect(await store.touch(b.accountId,T+MIN)).toEqual({lastOnline:T+MIN,previousVisit:null});
   });
   it('clears both activity values on deletion and starts fresh on re-registration',async()=>{
    const store=await make();const a=await account(store,{...s('s1',T),idleMs:60*MIN,absoluteMs:90*MIN});
    expect(await store.touch(a.accountId,T)).toEqual({lastOnline:T,previousVisit:null});
    expect(await store.touch(a.accountId,T+30*MIN)).toEqual({lastOnline:T+30*MIN,previousVisit:T});
    const proof={accountId:a.accountId,sessionHash:'s1',now:()=>T+30*MIN};
    expect(await store.issueDeletion('delete-activity',proof,proof.now()+MIN)).toBe(a.email);
    await deletions(store).delete(proof,'delete-activity',{read:async()=>[],append:async()=>{}});
    expect(await store.accountByEmail(a.email)).toBeNull();
    expect(await store.touch(a.accountId,T+31*MIN)).toBeNull();
    const replacement=await account(store,s('s1',T+31*MIN));
    expect(replacement.accountId).not.toBe(a.accountId);
    expect(await store.touch(replacement.accountId,T+31*MIN)).toEqual({lastOnline:T+31*MIN,previousVisit:null});
   });
  });
  describe('sign-in code attempts',()=>{
   const sr=(hash:string,requestHash:string,now=100):SessionInput=>({hash,now,csrfHash:'csrfhash',idleMs:100,absoluteMs:250,requestHash});
   const grant=(store:AuthStore,hash:string,requestHash:string,codeHash:string|null='ch')=>store.issue({hash,email:'p@example.com',accountId:null,expiresAt:200,requestHash,codeHash:codeHash??undefined},100);
   it('counts every guess on the request, then locks without counting further',async()=>{
    const store=await make();await grant(store,'g1','rq1');
    expect(await store.attemptCode('rq1',100,3)).toEqual({status:'counted',tokenHash:'g1',codeHash:'ch',attempts:1});
    expect(await store.attemptCode('rq1',100,3)).toMatchObject({status:'counted',attempts:2});expect(await store.attemptCode('rq1',100,3)).toMatchObject({status:'counted',attempts:3});
    expect(await store.attemptCode('rq1',100,3)).toEqual({status:'locked'});expect(await store.attemptCode('rq1',100,3)).toEqual({status:'locked'});
    // Another login request has its own count.
    await grant(store,'g2','rq2');expect(await store.attemptCode('rq2',100,3)).toMatchObject({status:'counted',tokenHash:'g2',attempts:1});
   });
   it('never counts past the limit under parallel guesses',async()=>{
    const store=await make();await grant(store,'g1','rq1');
    const results=await Promise.all(Array.from({length:12},()=>store.attemptCode('rq1',100,5)));
    expect(results.filter(r=>r.status==='counted')).toHaveLength(5);expect(results.filter(r=>r.status==='locked')).toHaveLength(7);
    expect(results.flatMap(r=>r.status==='counted'?[r.attempts]:[]).sort()).toEqual([1,2,3,4,5]);
   });
   it('finds nothing for an unknown binding, a grant without code, or an expired grant',async()=>{
    const store=await make();await grant(store,'g1','rq1');await grant(store,'g2','rq2',null);
    expect(await store.attemptCode('other',100,5)).toEqual({status:'none'});expect(await store.attemptCode('rq2',100,5)).toEqual({status:'none'});
    expect(await store.attemptCode('rq1',200,5)).toEqual({status:'none'});
   });
   it('lets the redeeming browser retry a redeemed link inside the retry window only, while its first session lives',async()=>{
    const store=await make();const retry=(hash:string,now=100):SessionInput=>({...s(hash,now),retryMs:50});
    await store.issue({hash:'g',email:'p@example.com',accountId:null,expiresAt:1000,requestHash:'r'},100);
    const first=await store.redeem('g',retry('s1'));expect(first).not.toBeNull();
    expect(await store.redeem('g',{...retry('sx'),requestHash:'other'})).toBeNull();
    expect(await store.redeem('g',retry('s2',120))).toEqual({...first,firstActivation:false});
    expect((await store.session('s1',120,100))?.accountId).toBe(first!.accountId);expect((await store.session('s2',120,100))?.accountId).toBe(first!.accountId);
    expect(await store.redeem('g',retry('s3',150))).toBeNull();
    await store.issue({hash:'g2',email:'p@example.com',accountId:first!.accountId,expiresAt:1000,requestHash:'r'},100);
    expect(await store.redeem('g2',retry('t1',100))).not.toBeNull();await store.revoke('t1');expect(await store.redeem('g2',retry('t2',110))).toBeNull();
   });
   it('shares one-time use with the link: a used grant has no code and a used code leaves no link',async()=>{
    const store=await make();await grant(store,'g1','rq1');await grant(store,'g2','rq2');
    expect(await store.redeem('g1',sr('s1','rq1'))).not.toBeNull();expect(await store.attemptCode('rq1',100,5)).toEqual({status:'none'});
    const counted=await store.attemptCode('rq2',100,5);expect(counted).toMatchObject({status:'counted',tokenHash:'g2'});
    expect(await store.redeem('g2',sr('s2','other-browser'))).toBeNull();
    expect(await store.redeem('g2',sr('s3','rq2'))).not.toBeNull();expect(await store.redeem('g2',sr('s4','rq2'))).toBeNull();expect(await store.attemptCode('rq2',100,5)).toEqual({status:'none'});
   });
  });
  describe('sign out other devices (#2649)',()=>{
   const input=(hash:string,now=100):SessionInput=>({hash,now,csrfHash:'csrfhash',idleMs:1000,absoluteMs:5000,requestHash:'r'});
   const signIn=async(store:AuthStore,session:string,email='p@example.com',more:Partial<SessionInput>={})=>{
    await store.issue({hash:`grant-${session}`,email,accountId:(await store.accountByEmail(email))?.accountId??null,expiresAt:900,requestHash:'r'},100);
    return (await store.redeem(`grant-${session}`,{...input(session),...more}))!;
   };
   const world=async()=>{
    const store=await make();const account=await signIn(store,'here');await signIn(store,'lost');await signIn(store,'tablet');const other=await signIn(store,'stranger','q@example.com');
    const proof=(sessionHash='here',now=100,accountId=account.accountId)=>({accountId,sessionHash,now:()=>now});
    const live=async(now=100)=>{const out:string[]=[];for(const hash of ['here','lost','tablet','stranger'])if(await store.session(hash,now,1000,undefined,false))out.push(hash);return out;};
    return {store,account,other,proof,live};
   };
   const ALL=['here','lost','tablet','stranger'];
   it('ends every other session of the account only, and keeps the initiating session with its deadlines',async()=>{
    const w=await world();
    expect(await w.store.issueSignOutOthers(w.proof(),'code',200)).toBe('p@example.com');
    expect(await w.live()).toEqual(ALL);
    expect(await w.store.signOutOthers(w.proof('here',150),'code',5)).toBe('done');
    expect(await w.live()).toEqual(['here','stranger']);
    expect(await w.store.session('here',1099,1000,undefined,false)).not.toBeNull();
    expect(await w.store.session('here',1100,1000,undefined,false)).toBeNull();
   });
   it('answers the same code again without ending a session that began after the first confirmation',async()=>{
    const w=await world();await w.store.issueSignOutOthers(w.proof(),'code',200);
    expect(await w.store.signOutOthers(w.proof(),'code',2)).toBe('done');
    await signIn(w.store,'lost-again');
    for(let i=0;i<4;i++)expect(await w.store.signOutOthers(w.proof(),'code',2)).toBe('repeated');
    expect(await w.store.session('lost-again',100,1000)).not.toBeNull();
    // The receipt ends with the code.
    expect(await w.store.signOutOthers(w.proof('here',200),'code',2)).toBe('expired');
    expect(await w.store.session('lost-again',200,1000)).not.toBeNull();
   });
   it('rejects a missing, wrong, expired and locked code without ending a session',async()=>{
    const w=await world();
    expect(await w.store.signOutOthers(w.proof(),'code',3)).toBe('expired');
    await w.store.issueSignOutOthers(w.proof(),'code',200);
    expect(await w.store.signOutOthers(w.proof(),'nope',3)).toBe('wrong-code');
    expect(await w.store.signOutOthers(w.proof(),'nope',3)).toBe('wrong-code');
    expect(await w.store.signOutOthers(w.proof(),'nope',3)).toBe('locked');
    expect(await w.store.signOutOthers(w.proof(),'code',3)).toBe('locked');
    expect(await w.live()).toEqual(ALL);
    // A new code replaces the locked one and the old code stays dead.
    await w.store.issueSignOutOthers(w.proof(),'next',200);
    expect(await w.store.signOutOthers(w.proof(),'code',3)).toBe('wrong-code');
    expect(await w.store.signOutOthers(w.proof('here',200),'next',3)).toBe('expired');
    expect(await w.live(200)).toEqual(ALL);
   });
   it('binds the code to the session that asked, and refuses an ended session or a foreign account',async()=>{
    const w=await world();await w.store.issueSignOutOthers(w.proof(),'code',200);
    expect(await w.store.signOutOthers(w.proof('lost'),'code',5)).toBe('expired');
    expect(await w.store.signOutOthers(w.proof('stranger',100,w.other.accountId),'code',5)).toBe('expired');
    expect(await w.store.signOutOthers(w.proof('here',100,w.other.accountId),'code',5)).toBe('unauthorized');
    expect(await w.store.issueSignOutOthers(w.proof('stranger'),'x',200)).toBeNull();
    expect(await w.live()).toEqual(ALL);
    await w.store.revoke('here');
    expect(await w.store.signOutOthers(w.proof(),'code',5)).toBe('unauthorized');
    expect(await w.store.issueSignOutOthers(w.proof(),'code',200)).toBeNull();
    expect(await w.live()).toEqual(['lost','tablet','stranger']);
   });
   it('never counts past the limit under parallel guesses, and ends sessions once under parallel confirmations',async()=>{
    const w=await world();await w.store.issueSignOutOthers(w.proof(),'code',200);
    const guesses=await Promise.all(Array.from({length:8},()=>w.store.signOutOthers(w.proof(),'nope',3)));
    expect(guesses.filter(g=>g==='wrong-code')).toHaveLength(2);expect(guesses.filter(g=>g==='locked')).toHaveLength(6);
    await w.store.issueSignOutOthers(w.proof(),'code',200);
    const confirms=await Promise.all(Array.from({length:4},()=>w.store.signOutOthers(w.proof(),'code',3)));
    expect(confirms.sort()).toEqual(['done','repeated','repeated','repeated']);
   });
   it('leaves one of two devices signed in when both confirm at once',async()=>{
    const w=await world();await w.store.issueSignOutOthers(w.proof('here'),'a',200);await w.store.issueSignOutOthers(w.proof('lost'),'b',200);
    const results=await Promise.all([w.store.signOutOthers(w.proof('here'),'a',5),w.store.signOutOthers(w.proof('lost'),'b',5)]);
    expect(results.sort()).toEqual(['done','unauthorized']);
    expect(await w.live()).toHaveLength(2);
   });
   it('keeps a login that a retry of an older link would bring back signed out',async()=>{
    const w=await world();await signIn(w.store,'late','p@example.com',{retryMs:500});
    expect(await w.store.redeem('grant-late',{...input('late-retry'),retryMs:500})).not.toBeNull();
    await w.store.issueSignOutOthers(w.proof(),'code',200);expect(await w.store.signOutOthers(w.proof(),'code',5)).toBe('done');
    expect(await w.store.redeem('grant-late',{...input('late-retry-2'),retryMs:500})).toBeNull();
    expect(await w.store.session('late-retry',100,1000)).toBeNull();
   });
   it('drops the retry of the initiating session\'s own link too',async()=>{
    const w=await world();await signIn(w.store,'own','p@example.com',{retryMs:500});
    await w.store.issueSignOutOthers(w.proof('own'),'code',200);expect(await w.store.signOutOthers(w.proof('own'),'code',5)).toBe('done');
    expect(await w.store.redeem('grant-own',{...input('own-retry'),retryMs:500})).toBeNull();
    expect(await w.store.session('own',100,1000)).not.toBeNull();
   });
   it('serialises with a simultaneous login: the new session is ended or began afterwards, never half of it',async()=>{
    const w=await world();await w.store.issue({hash:'race',email:'p@example.com',accountId:w.account.accountId,expiresAt:900,requestHash:'r'},100);
    await w.store.issueSignOutOthers(w.proof(),'code',200);
    const [account,result]=await Promise.all([w.store.redeem('race',{...input('racer'),retryMs:500}),w.store.signOutOthers(w.proof(),'code',5)]);
    expect(account).not.toBeNull();expect(result).toBe('done');expect(await w.live()).toEqual(['here','stranger']);
    // The retry row lives exactly as long as the session it belongs to.
    const alive=await w.store.session('racer',100,1000);
    expect(!!(await w.store.redeem('race',{...input('racer-2'),retryMs:500}))).toBe(!!alive);
   });
   it('can never be redeemed or guessed as a sign-in, before or after it was used',async()=>{
    const w=await world();await w.store.issueSignOutOthers(w.proof(),'code',200);
    const asSignIn=async()=>{
     // What the routes can look up: the SHA-256 of any string a client sends, here also of the keys the row is stored under.
     for(const key of ['here','code',...['here','code','sign-out-others:here','sign-out-others:done'].map(sent=>createHash('sha256').update(sent).digest('hex'))]){
      expect(await w.store.hasGrant(key,100)).toBe(false);
      expect(await w.store.attemptCode(key,100,5)).toEqual({status:'none'});
      expect(await w.store.redeem(key,{...input('stolen'),requestHash:key})).toBeNull();
     }
     expect(await w.store.session('stolen',100,1000)).toBeNull();
    };
    await asSignIn();expect(await w.store.signOutOthers(w.proof(),'code',5)).toBe('done');await asSignIn();
    expect(await w.store.signOutOthers(w.proof(),'code',5)).toBe('repeated');
   });
   it('works neither as a deletion proof nor from one',async()=>{
    const w=await world();await w.store.issueSignOutOthers(w.proof(),'code',200);
    await expect(deletions(w.store).delete(w.proof(),'code',{read:async()=>[],append:async()=>{}})).rejects.toMatchObject({code:'invalid-choice'});
    await w.store.issueDeletion('delete-proof',w.proof(),200);
    expect(await w.store.signOutOthers(w.proof(),'delete-proof',5)).toBe('wrong-code');
    expect(await w.live()).toEqual(ALL);
   });
  });
 });
}
