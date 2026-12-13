import { memoryWorld } from '../src/memory-world';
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

// The deletion fence of these reads is the read-fence contract's (read-fence-contract.ts, #1665).
it('224 memory storage separates docs, tombstones and archives',async()=>{
 let at=NOW;const { store, auth } = memoryWorld(()=>at);
 await verifyStorage(store,auth,n=>{at=n;});
 expect((await store.admin.stats(NOW)).storage.databaseBytes).toBeNull();
});

import { verifyAdminAccounts } from './admin-accounts-contract';
it('995 memory pages known and unknown timestamps consistently without reserved accounts', async () => {
  await verifyAdminAccounts(memoryAuthStore());
});

it('1631 memory stores share the linked device count where they are built, with no admin route registered',async()=>{
 const { store, auth } = memoryWorld(()=>NOW);
 await auth.issue({hash:'owner',email:'owner@example.com',accountId:null,expiresAt:NOW+1000,requestHash:'r'},NOW);
 const owner=(await auth.redeem('owner',{hash:'owner-session',csrfHash:'csrf',now:NOW,idleMs:60_000,absoluteMs:60_000,requestHash:'r'}))!;
 const proof={accountId:owner.accountId,sessionHash:'owner-session',now:()=>NOW};
 let revision=0;
 for(const name of ['one','two']){
  const device=await store.createDevice(`secret-${name}`);
  revision=(await store.accounts.select(proof,device,{local:[],accountRevision:revision,deviceRevision:0,choice:'local'},{maxDocs:10,maxBytes:1000})).revision;
 }
 await store.createDevice('guest');
 expect((await auth.accountsPage(null)).accounts.map(a=>a.deviceCount)).toEqual([2]);
});

import { accountHarness } from './account-saves-contract';
import { seedBotMatches, sortedBotDays } from './admin-store-contract';
it('2159 memory counts verified bot matches per UTC day, bot personality and level', async () => {
  const { store, auth } = memoryWorld(), f = await accountHarness(store, auth);
  const expected = await seedBotMatches(f);
  expect(sortedBotDays(await store.admin.botMatchesPerDay(NOW))).toEqual(expected);
});

import { verifyAdminPublishedNames } from './admin-accounts-contract';
it('2374 memory accounts include only published names and current visibility', async () => {
  const { store, auth } = memoryWorld();
  await verifyAdminPublishedNames(store, auth);
});
