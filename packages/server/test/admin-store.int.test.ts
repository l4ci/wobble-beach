import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { activate, DAY, NOW, verifyStorage } from './admin-store-contract';
import { throwawaySchemas } from './throwaway-schema';
const schemas=throwawaySchemas();
let pool:pg.Pool;
beforeAll(async()=>{if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');pool=createPool(process.env.DATABASE_URL);await migrate(pool);});
beforeEach(async()=>{await pool.query('TRUNCATE accounts,devices,pending_account_deletions,revoked_device_tokens CASCADE');});
afterAll(async()=>{await pool.end();});

it('224 postgres activation boundaries exclude reservations and preserve historical unknowns',async()=>{
 const auth=pgAuthStore(pool);
 await pool.query("INSERT INTO accounts(email,created_at) VALUES('historical@example.com',NULL)");
 for(const [key,at] of [['week',NOW-7*DAY],['month',NOW-30*DAY],['older',NOW-30*DAY-1],['future',NOW+1]] as const)await activate(auth,key,at);
 await auth.issue({hash:'pending',email:'pending@example.com',accountId:null,expiresAt:NOW+1000,requestHash:'r'},NOW);
 expect(await auth.stats(NOW)).toEqual({total:5,new7Days:1,new30Days:2,unknownCreatedAt:1});
 await auth.issue({hash:'again',email:'historical@example.com',accountId:null,expiresAt:NOW+1000,requestHash:'r'},NOW);
 await auth.redeem('again',{hash:'historical-session',csrfHash:'csrf',now:NOW,idleMs:1000,absoluteMs:1000,requestHash:'r'});
 expect((await auth.stats(NOW)).unknownCreatedAt).toBe(1);
 const historical=(await auth.accountByEmail('historical@example.com'))!;
 await pool.query('INSERT INTO pending_account_deletions VALUES($1,ARRAY[]::text[])',[historical.accountId]);
 expect((await auth.stats(NOW)).total).toBe(4);
});

it('224 postgres matches memory storage aggregates and excludes deletion fences and denial markers',async()=>{
 const store=pgStore(pool),auth=pgAuthStore(pool);
 const {a}=await verifyStorage(store,auth,()=>{},async(id,at)=>{await pool.query('UPDATE devices SET created_at=$2 WHERE id=$1',[id,new Date(at)]);});
 expect((await store.admin.stats(NOW)).storage.databaseBytes).toBeGreaterThan(0);
 // Detached denial tokens carry no device and must not create phantom guests.
 await pool.query("INSERT INTO revoked_device_tokens VALUES('denied')");
 await pool.query('INSERT INTO pending_account_deletions VALUES($1,ARRAY[]::text[])',[a.accountId]);
 expect((await store.admin.stats(NOW)).devices).toEqual({guests:4,new7Days:1,new30Days:2});
 expect((await store.admin.stats(NOW)).storage).toMatchObject({documents:1,tombstones:1,accountDocuments:0,accountDocumentBytes:0});
 await pool.query('DELETE FROM accounts WHERE id=$1',[a.accountId]);
 expect((await auth.stats(NOW)).total).toBe(0);
 expect((await store.admin.stats(NOW)).devices.guests).toBe(4);
});

it('224 migration preserves old installs and SQL, reruns, and never fabricates historical acquisition',async()=>{
 // A throwaway schema (throwaway-schema.ts) holding only an isolated pre-admin accounts table.
 const legacy=await schemas.fresh();const dir=await mkdtemp(join(tmpdir(),'wobble-admin-migration-'));
 try {
  await legacy.query('CREATE TABLE accounts(id serial PRIMARY KEY,email text,activated boolean DEFAULT true); INSERT INTO accounts(email) VALUES(\'old@example.com\')');
  const sql=await readFile(new URL('../migrations/006_admin_stats.sql',import.meta.url),'utf8');
  await writeFile(join(dir,'006_admin_stats.sql'),sql);
  // Run the normal migration ledger twice against the same isolated pre-admin schema.
  expect(await migrate(legacy,dir+'/')).toEqual(['006_admin_stats.sql']);
  expect(await migrate(legacy,dir+'/')).toEqual([]);
  expect((await legacy.query('SELECT created_at FROM accounts')).rows[0].created_at).toBeNull();
  await legacy.query("INSERT INTO accounts(email) VALUES('new@example.com')");
  expect((await legacy.query("SELECT created_at FROM accounts WHERE email='new@example.com'")).rows[0].created_at).toBeInstanceOf(Date);
  expect((await legacy.query('SELECT id,email,activated FROM accounts')).rowCount).toBe(2);
 }finally{await rm(dir,{recursive:true,force:true});}
});

import { verifyAdminAccounts } from './admin-accounts-contract';
import { parseAdminAccountCursor } from '../src/admin-accounts';
it('995 postgres pages known and unknown timestamps consistently and skips deletion fences', async () => {
  const auth = pgAuthStore(pool);
  const { rows, first } = await verifyAdminAccounts(auth);
  await pool.query('DELETE FROM accounts WHERE id=$1', [rows[49]!.accountId]);
  expect((await auth.accountsPage(parseAdminAccountCursor(first.nextCursor!))).accounts).toEqual(rows.slice(50, 100));
  await pool.query('INSERT INTO pending_account_deletions VALUES($1,ARRAY[]::text[])', [rows[0]!.accountId]);
  const page = await auth.accountsPage(null);
  expect(page.accounts.map(a => a.accountId)).not.toContain(rows[0]!.accountId);
});

it('1631 postgres counts new accounts and devices per UTC day and linked devices per account', async () => {
  const store = pgStore(pool), auth = pgAuthStore(pool);
  const midnight = Date.UTC(2026, 10, 3), first = midnight - 29 * DAY;
  const owner = await activate(auth, 'today', midnight);
  await activate(auth, 'yesterday', midnight - 1);
  await activate(auth, 'before', first - 1);
  await pool.query("INSERT INTO accounts(email,created_at) VALUES('historical@example.com',NULL)");
  const device = async (hash: string, at: number, accountId: string | null) => {
    const id = await store.createDevice(hash);
    await pool.query('UPDATE devices SET created_at=$2,account_id=$3 WHERE id=$1', [id, new Date(at), accountId]);
  };
  await device('linked', midnight, owner.accountId);
  await device('revoked', midnight, owner.accountId);
  await device('guest', midnight - 1, null);
  await device('old', first - 1, null);
  await pool.query("INSERT INTO revoked_device_tokens VALUES('revoked')");
  expect((await auth.accountsPerDay(NOW)).sort((a, b) => a.day.localeCompare(b.day))).toEqual([{ day: '2026-11-02', accounts: 1 }, { day: '2026-11-03', accounts: 1 }]);
  expect((await store.admin.devicesPerDay(NOW)).sort((a, b) => a.day.localeCompare(b.day))).toEqual([{ day: '2026-11-02', devices: 1, guestDevices: 1 }, { day: '2026-11-03', devices: 1, guestDevices: 0 }]);
  const counts = (await auth.accountsPage(null)).accounts.map(a => a.deviceCount);
  expect(counts.reduce<number>((n, c) => n + c!, 0)).toBe(1);
  expect((await auth.accountsPage(null)).accounts.find(a => a.accountId === owner.accountId)!.deviceCount).toBe(1);
  await pool.query('INSERT INTO pending_account_deletions VALUES($1,ARRAY[]::text[])', [owner.accountId]);
  expect(await auth.accountsPerDay(NOW)).toEqual([{ day: '2026-11-02', accounts: 1 }]);
  expect((await store.admin.devicesPerDay(NOW)).map(d => d.day)).toEqual(['2026-11-02']);
});

it('1631 an index on devices.account_id backs the per-page device count join', async () => {
  const defs = (await pool.query<{ indexdef: string }>("SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'devices'")).rows.map(r => r.indexdef);
  expect(defs.filter(d => /\(account_id\)/.test(d))).toHaveLength(1);
});
