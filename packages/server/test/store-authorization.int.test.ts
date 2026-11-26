import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { storeAuthorizationContract } from './store-authorization-contract';
// A throwaway schema, as in accounts.int.test.ts: the deletion cases leave fences and revoked tokens behind that
// the other files must not see, and the suite's own tables stay untouched.
const schema='wobble_store_auth_'+randomBytes(6).toString('hex');
let admin:pg.Pool;let pool:pg.Pool;
beforeAll(async()=>{
 if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');
 admin=createPool(process.env.DATABASE_URL);await admin.query(`CREATE SCHEMA ${schema}`);
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('options',`-c search_path=${schema}`);pool=createPool(url.toString());await migrate(pool);
});
afterAll(async()=>{await pool?.end();await admin?.query(`DROP SCHEMA ${schema} CASCADE`);await admin?.end();});
storeAuthorizationContract('postgres',async()=>{
 await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens CASCADE');
 return accountHarness(pgStore(pool),pgAuthStore(pool));
});
