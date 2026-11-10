import { describe, expect, it } from 'vitest';
import type { AuthStore, SessionInput } from '../src/auth-store';
export function authStoreContract(name:string,make:()=>Promise<AuthStore>):void {
 describe(`223 ${name} auth store parity`,()=>{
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
 });
}
