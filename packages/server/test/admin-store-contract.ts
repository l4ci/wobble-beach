import { expect } from 'vitest';
import type { AuthStore } from '../src/auth-store';
import type { DocStore } from '../src/store';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits } from '../src/account-save-store';
import { docBytes } from '../src/store';
export const NOW=Date.UTC(2026,10,3,12);
export const DAY=86_400_000;
export async function activate(auth:AuthStore,key:string,at:number){
 await auth.issue({hash:key,email:`${key}@example.com`,accountId:null,expiresAt:at+1000},at);
 return (await auth.redeem(key,{hash:`session-${key}`,csrfHash:'csrf',now:at,idleMs:100*DAY,absoluteMs:100*DAY}))!;
}
export async function verifyStorage(store:DocStore,auth:AuthStore,setTime:(n:number)=>void,stamp?:(device:string,at:number)=>Promise<void>){
 const create=async(key:string,at:number)=>{setTime(at);const id=await store.createDevice(key);await stamp?.(id,at);return id;};
 const guest=await create('guest',NOW-7*DAY);
 await create('month',NOW-30*DAY);
 await create('older',NOW-30*DAY-1);
 await create('future',NOW+1);
 const linked=await create('linked',NOW-7*DAY+1);
 const a=await activate(auth,'owner',NOW);
 store.accounts.bindSessionCheck?.(auth.isSessionLive!.bind(auth));
 const live={key:'streak:1' as const,body:{cur:2,best:3},updatedAt:1};
 const dead={key:'streak:2' as const,body:null,updatedAt:1};
 await store.upsert(guest,[live,dead]);await store.upsert(linked,[live]);
 const proof={accountId:a.accountId,sessionHash:'session-owner',now:()=>NOW};
 const collection=[{...live,updatedAt:0}];
 await store.accounts.select(proof,linked,{local:collection,accountRevision:0,deviceRevision:1,choice:'local'},limits);
 const stats=await store.admin.stats(NOW);
 expect(stats.devices).toEqual({guests:4,new7Days:2,new30Days:3});
 expect(stats.storage).toMatchObject({documents:2,tombstones:1,documentBytes:2*docBytes(live)+docBytes(dead),accountDocuments:1,accountDocumentBytes:Buffer.byteLength(JSON.stringify(collection)),snapshots:1,snapshotBytes:Buffer.byteLength(JSON.stringify(collection))});
 // Account collections also retain deletion markers; they must not inflate active documents.
 await store.accounts.write(proof,linked,[live,dead],1,limits);
 expect((await store.admin.stats(NOW)).storage.accountDocuments).toBe(1);
 return {proof,linked,a};
}
