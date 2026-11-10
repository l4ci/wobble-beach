import type pg from 'pg';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgRoomMetricsStore } from '../src/pg-room-metrics-store';
import { roomMetricsContract } from './room-metrics-store.test';
let pool:pg.Pool;
beforeAll(async()=>{if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');pool=createPool(process.env.DATABASE_URL);await migrate(pool);});
afterAll(async()=>{await pool.end();});
roomMetricsContract('postgres',async()=>{await pool.query('TRUNCATE room_metric_runs,room_metric_gaps,room_metric_events CASCADE');return pgRoomMetricsStore(pool);});
it('224 room migration is additive, reruns and preserves existing device/account queries',async()=>{
 await pool.query('TRUNCATE accounts,devices,pending_account_deletions,revoked_device_tokens CASCADE');
 await pool.query("INSERT INTO accounts(email) VALUES('room-migration@example.com')");
 await pool.query("INSERT INTO devices(secret_hash) VALUES('room-migration-device')");
 expect(await migrate(pool)).toEqual([]);expect(await migrate(pool)).toEqual([]);
 expect((await pool.query('SELECT email,activated,is_admin FROM accounts')).rows).toEqual([{email:'room-migration@example.com',activated:true,is_admin:false}]);
 expect((await pool.query('SELECT secret_hash,account_id,cloud_revision FROM devices')).rows).toEqual([{secret_hash:'room-migration-device',account_id:null,cloud_revision:'0'}]);
});
it('224 event write and watermark are one transaction on storage failure',async()=>{
 await pool.query('TRUNCATE room_metric_runs,room_metric_gaps,room_metric_events CASCADE');
 const store=pgRoomMetricsStore(pool);
 await expect(store.persist({runId:'failed',startedAt:1,watermark:3,closed:false,gap:null,events:[{id:'invalid',at:2,kind:'invalid' as 'code'}]})).rejects.toThrow();
 expect((await store.read(4)).since).toBeNull();
 expect((await pool.query('SELECT count(*)::int AS n FROM room_metric_events')).rows[0].n).toBe(0);
});

it('224 applies room migration to seeded older schema without changing old queries',async()=>{
 const schema='room_migration_test',client=await pool.connect(),dir=await mkdtemp(join(tmpdir(),'wobble-room-migration-'));
 try {
  await client.query(`CREATE SCHEMA ${schema}`);await client.query(`SET search_path TO ${schema}`);
  await client.query("CREATE TABLE accounts(id int PRIMARY KEY,email text); CREATE TABLE devices(id int PRIMARY KEY,secret_hash text); INSERT INTO accounts VALUES(1,'old@example.com'); INSERT INTO devices VALUES(1,'hash')");
  await writeFile(join(dir,'007_room_metrics.sql'),await readFile(new URL('../migrations/007_room_metrics.sql',import.meta.url),'utf8'));
  const dedicated={connect:async()=>({query:client.query.bind(client),release(){}})} as unknown as pg.Pool;
  expect(await migrate(dedicated,dir+'/')).toEqual(['007_room_metrics.sql']);expect(await migrate(dedicated,dir+'/')).toEqual([]);
  expect((await client.query('SELECT * FROM accounts')).rows).toEqual([{id:1,email:'old@example.com'}]);expect((await client.query('SELECT * FROM devices')).rows).toEqual([{id:1,secret_hash:'hash'}]);
  await client.query("INSERT INTO accounts VALUES(2,'next@example.com'); INSERT INTO devices VALUES(2,'next-hash')");
  expect((await client.query('SELECT count(*)::int AS n FROM room_metric_events')).rows[0].n).toBe(0);
 }finally{await client.query('SET search_path TO public');await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);client.release();await rm(dir,{recursive:true,force:true});}
});

it('821 retention deletes run about once an hour, not on every write',async()=>{
 await pool.query('TRUNCATE room_metric_runs,room_metric_gaps,room_metric_events CASCADE');
 const store=pgRoomMetricsStore(pool),W=Date.UTC(2026,10,3,12),old=Date.UTC(2026,10,3)-30*86_400_000;
 const batch=(watermark:number)=>({runId:'prune',startedAt:W,watermark,closed:false,gap:null,events:[]});
 const oldRows=async()=>(await pool.query('SELECT count(*)::int AS n FROM room_metric_events WHERE id=$1',['old'])).rows[0].n;
 await store.persist(batch(W));
 await pool.query("INSERT INTO room_metric_events(id,at,kind) VALUES('old',$1,'code')",[old]);
 await store.persist(batch(W+1000));expect(await oldRows()).toBe(1);
 await store.persist(batch(W+3_599_000));expect(await oldRows()).toBe(1);
 await store.persist(batch(W+3_600_000));expect(await oldRows()).toBe(0);
});
