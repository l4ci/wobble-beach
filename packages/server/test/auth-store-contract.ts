import { describe, expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import type { TagDraw } from '../src/account-numbers';
import type { AuthStore, SessionInput } from '../src/auth-store';
import type { AccountDeletionStore } from '../src/deletion-store';
export function authStoreContract(name:string,make:(draw?:TagDraw)=>Promise<AuthStore>,deletions:(store:AuthStore)=>AccountDeletionStore):void {
 contractSuite(`223 ${name} auth store parity`,()=>{
  const s=(hash:string,now=100):SessionInput=>({hash,now,csrfHash:'csrfhash',idleMs:100,absoluteMs:250,requestHash:'r'});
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
 });
}
