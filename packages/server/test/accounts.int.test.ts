import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { createPool, migrate } from '../src/db';
import { pgAuthStore } from '../src/pg-auth-store';
import { authStoreContract } from './auth-store-contract';
let pool:pg.Pool;
beforeAll(async()=>{if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');pool=createPool(process.env.DATABASE_URL);await migrate(pool);});
afterAll(async()=>{await pool.end();});
authStoreContract('postgres',async()=>{await pool.query('TRUNCATE accounts CASCADE');return pgAuthStore(pool);});
describe('223 additive ownership and token lifecycle',()=>{
 it('keeps device documents untouched and reserves cascading collection/snapshot ownership',async()=>{
  await pool.query('TRUNCATE accounts,devices CASCADE');const d=await pool.query("INSERT INTO devices(secret_hash) VALUES('device-w2') RETURNING id");
  await pool.query("INSERT INTO docs(device_id,key,body,updated_at) VALUES($1,'streak:1','{\"cur\":3}',1)",[d.rows[0].id]);
  const before=(await pool.query('SELECT * FROM devices')).rows;const docs=(await pool.query('SELECT * FROM docs')).rows;
  const store=pgAuthStore(pool);await store.issue({hash:'g',email:'p@example.com',accountId:null,expiresAt:200},100);const a=(await store.redeem('g',{hash:'s',csrfHash:'c',now:100,idleMs:100,absoluteMs:200}))!;
  expect((await pool.query('SELECT * FROM devices')).rows).toEqual(before);expect((await pool.query('SELECT * FROM docs')).rows).toEqual(docs);
  await pool.query("INSERT INTO account_collections(account_id,body) VALUES($1,'[]')",[a.accountId]);await pool.query("INSERT INTO account_snapshots(account_id,name,body,revision) VALUES($1,'initial','[]',0)",[a.accountId]);
  await pool.query('DELETE FROM accounts WHERE id=$1',[a.accountId]);expect((await pool.query('SELECT * FROM account_sessions')).rows).toEqual([]);expect((await pool.query('SELECT * FROM account_collections')).rows).toEqual([]);expect((await pool.query('SELECT * FROM account_snapshots')).rows).toEqual([]);
 });
});
