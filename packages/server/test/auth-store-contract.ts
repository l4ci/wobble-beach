import { describe, expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import type { AuthStore, SessionInput } from '../src/auth-store';
export function authStoreContract(name:string,make:()=>Promise<AuthStore>):void {
 contractSuite(`223 ${name} auth store parity`,()=>{
  const s=(hash:string,now=100):SessionInput=>({hash,now,csrfHash:'csrfhash',idleMs:100,absoluteMs:250,requestHash:'r'});
  it('atomically consumes one hashed grant, keeps same account and rejects expiry',async()=>{
   const store=await make();await store.issue({hash:'grant',email:'p@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
   const results=await Promise.all([store.redeem('grant',s('s1')),store.redeem('grant',s('s2'))]);expect(results.filter(Boolean)).toHaveLength(1);
   const account=results.find(Boolean)!;await store.issue({hash:'grant2',email:'p@example.com',accountId:account.accountId,expiresAt:200,requestHash:'r'},100);
   expect(await store.redeem('grant2',s('s3'))).toEqual(account);await store.issue({hash:'expired',email:'p@example.com',accountId:account.accountId,expiresAt:200,requestHash:'r'},100);expect(await store.redeem('expired',s('s4',200))).toBeNull();
  });
  it('rotates replaced sessions, enforces idle/absolute expiry, and revokes all sessions on privilege change',async()=>{
   const store=await make();await store.issue({hash:'grant',email:'p@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);const account=(await store.redeem('grant',s('s1')))!;
   await store.issue({hash:'grant2',email:'p@example.com',accountId:account.accountId,expiresAt:200,requestHash:'r'},100);await store.redeem('grant2',s('s2'),'s1');expect(await store.session('s1',100,100)).toBeNull();
   expect(await store.session('s2',190,100)).toMatchObject(account);expect(await store.session('s2',280,100)).toMatchObject(account);expect(await store.session('s2',350,100)).toBeNull();
   await store.issue({hash:'grant3',email:'p@example.com',accountId:account.accountId,expiresAt:500,requestHash:'r'},350);await store.redeem('grant3',s('s3',350));expect(await store.setRole(account.accountId,true)).toBe(true);expect(await store.session('s3',350,100)).toBeNull();expect((await store.accountByEmail('p@example.com'))?.isAdmin).toBe(true);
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
