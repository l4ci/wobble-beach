import { expect, it } from 'vitest';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';

it('224 aggregate adapters expose only aggregate queries',()=>{
 expect(memoryStore()).toHaveProperty('admin');
 expect(memoryAuthStore()).toHaveProperty('stats');
});

import { activate, DAY, NOW, verifyStorage } from './admin-store-contract';

it('224 memory accounts count activation, boundaries and current records only',async()=>{
 const auth=memoryAuthStore();
 for(const [key,at] of [['week',NOW-7*DAY],['month',NOW-30*DAY],['older',NOW-30*DAY-1],['future',NOW+1]] as const)await activate(auth,key,at);
 await auth.issue({hash:'pending',email:'pending@example.com',accountId:null,expiresAt:NOW+1000,requestHash:'r'},NOW);
 expect(await auth.stats(NOW)).toEqual({total:4,new7Days:1,new30Days:2,unknownCreatedAt:0});
 // A second login cannot move the first activation into the recent window.
 await auth.issue({hash:'again',email:'older@example.com',accountId:null,expiresAt:NOW+1000,requestHash:'r'},NOW);
 await auth.redeem('again',{hash:'again-session',csrfHash:'csrf',now:NOW,idleMs:1000,absoluteMs:1000,requestHash:'r'});
 expect((await auth.stats(NOW)).new7Days).toBe(1);
});

it('224 memory storage separates docs, tombstones and archives and excludes deletion records',async()=>{
 let at=NOW;const store=memoryStore(()=>at);const auth=memoryAuthStore();
 store.deletions.bindAuth?.(auth.memoryDeletion!);
 const {proof}=await verifyStorage(store,auth,n=>{at=n;});
 expect((await store.admin.stats(NOW)).storage.databaseBytes).toBeNull();
 await auth.issueDeletion('delete',proof,NOW+1000);
 await store.deletions.delete(proof,'delete',{async append(){},async read(){return [];}});
 expect((await auth.stats(NOW)).total).toBe(0);
 expect((await store.admin.stats(NOW)).devices).toEqual({guests:4,new7Days:1,new30Days:2});
 expect((await store.admin.stats(NOW)).storage).toMatchObject({documents:1,tombstones:1,accountDocuments:0,accountDocumentBytes:0});
});

import { verifyAdminAccounts } from './admin-accounts-contract';
it('995 memory pages known and unknown timestamps consistently without reserved accounts', async () => {
  await verifyAdminAccounts(memoryAuthStore());
});
