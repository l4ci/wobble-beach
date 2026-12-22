import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { createPool, migrate } from '../src/db';
import { pgAuthStore } from '../src/pg-auth-store';
import { pgStore } from '../src/pg-store';
import { authStoreContract } from './auth-store-contract';
import { throwawaySchemas } from './throwaway-schema';
const schemas=throwawaySchemas();
let pool:pg.Pool;
beforeAll(async()=>{if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');pool=createPool(process.env.DATABASE_URL);await migrate(pool);});
afterAll(async()=>{await pool.end();});
authStoreContract('postgres',async draw=>{await pool.query('TRUNCATE accounts CASCADE');return pgAuthStore(pool,{drawTag:draw});},()=>pgStore(pool).deletions);
describe('223 additive ownership and token lifecycle',()=>{
 it('invalidates ownerless grants when upgrading an old SQL backup while preserving activated account roles',async()=>{
  // A throwaway schema (throwaway-schema.ts): migrate() and the stores see nothing of the suite's own tables.
  const legacy=await schemas.fresh();
  // Materialize the pre-fix schema, as restored from an old SQL snapshot.
  const {readFile}=await import('node:fs/promises');
  for(const file of ['001_init.sql','002_accounts.sql','003_account_saves.sql','004_account_deletion.sql'])await legacy.query(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
  await legacy.query("CREATE TABLE schema_migrations(name text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())");
  for(const file of ['001_init.sql','002_accounts.sql','003_account_saves.sql','004_account_deletion.sql'])await legacy.query('INSERT INTO schema_migrations(name) VALUES($1)',[file]);
  const a=(await legacy.query("INSERT INTO accounts(email,is_admin) VALUES('admin@example.com',true) RETURNING id")).rows[0];
  await legacy.query("INSERT INTO account_login_grants(token_hash,email,expires_at) VALUES('unowned','deleted@example.com',10000)");
  await legacy.query("INSERT INTO account_login_grants(token_hash,email,account_id,auth_epoch,expires_at) VALUES('owned','admin@example.com',$1,0,10000)",[a.id]);
  expect(await migrate(legacy)).toContain('005_login_grant_owners.sql');
  expect((await legacy.query("SELECT * FROM account_login_grants WHERE token_hash='unowned'")).rowCount).toBe(0);
  expect(await pgAuthStore(legacy).accountByEmail('admin@example.com')).toEqual({accountId:a.id,isAdmin:true,email:'admin@example.com'});
  // Migration 009 drops grants that carry no browser binding.
  expect((await legacy.query("SELECT 1 FROM account_login_grants WHERE token_hash='owned'")).rowCount).toBe(0);
 });

 it('owns grants before confirmation without registering the email or exposing role administration',async()=>{
  await pool.query('TRUNCATE accounts CASCADE');const auth=pgAuthStore(pool);
  await auth.issue({hash:'pending-one',email:'pending@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
  await auth.issue({hash:'pending-two',email:'pending@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
  const grants=(await pool.query('SELECT account_id,auth_epoch FROM account_login_grants ORDER BY token_hash')).rows;
  expect(grants[0].account_id).toEqual(expect.any(String));expect(grants[1]).toEqual(grants[0]);
  expect(await auth.accountByEmail('pending@example.com')).toBeNull();
  expect(await auth.setRole(grants[0].account_id,true)).toBe(false);
  const account=await auth.redeem('pending-one',{hash:'activated-session',csrfHash:'c',now:100,idleMs:100,absoluteMs:200,requestHash:'r'});
  expect(account).toEqual({accountId:grants[0].account_id,isAdmin:false,email:'pending@example.com',firstActivation:true});
  expect(await auth.accountByEmail('pending@example.com')).toEqual({accountId:grants[0].account_id,isAdmin:false,email:'pending@example.com'});
  expect((await pool.query("SELECT account_id,auth_epoch FROM account_login_grants WHERE token_hash='pending-two'")).rows[0]).toEqual(grants[0]);
 });

 it('binds a grant to its requesting browser and refuses unbound ones',async()=>{
  await pool.query('TRUNCATE accounts CASCADE');const auth=pgAuthStore(pool);const session=(requestHash:string)=>({hash:'bind-session',csrfHash:'c',now:100,idleMs:100,absoluteMs:200,requestHash});
  await auth.issue({hash:'bound',email:'bound@example.com',accountId:null,expiresAt:200,requestHash:'mine'},100);
  expect(await auth.hasGrant('bound',100)).toBe(true);expect(await auth.redeem('bound',session('theirs'))).toBeNull();
  expect(await auth.hasGrant('bound',100)).toBe(true);expect(await auth.redeem('bound',session('mine'))).not.toBeNull();
  // @ts-expect-error requestHash is required
  await expect(auth.issue({hash:'none',email:'none@example.com',accountId:null,expiresAt:200},100)).rejects.toThrow();
  await expect(pool.query("INSERT INTO account_login_grants(token_hash,email,expires_at,request_hash) VALUES('null-hash','n@example.com',200,NULL)")).rejects.toThrow();
 });

 it('2649 refuses a write, a session read and an old login retry of an ended session that waited for the confirmation to commit',async()=>{
  await pool.query('TRUNCATE accounts,devices CASCADE');
  let reached!:()=>void,release!:()=>void;const atCommit=new Promise<void>(r=>{reached=r;}),held=new Promise<void>(r=>{release=r;});
  const auth=pgAuthStore(pool,{beforeCommit:async op=>{if(op==='sign-out-others'){reached();await held;}}}),store=pgStore(pool);
  const session=(hash:string)=>({hash,csrfHash:'c',now:100,idleMs:1000,absoluteMs:2000,requestHash:'r',retryMs:500});
  const signIn=async(hash:string)=>{await auth.issue({hash:`g-${hash}`,email:'p@example.com',accountId:(await auth.accountByEmail('p@example.com'))?.accountId??null,expiresAt:900,requestHash:'r'},100);return (await auth.redeem(`g-${hash}`,session(hash)))!;};
  const {accountId}=await signIn('here');await signIn('lost');const device=await store.createDevice('lost-device');
  const proof=(sessionHash:string)=>({accountId,sessionHash,now:()=>100});
  await store.accounts.authorize(proof('lost'),device);
  await auth.issueSignOutOthers(proof('here'),'code',200);
  const confirm=auth.signOutOthers(proof('here'),'code',5);await atCommit;
  const late=Promise.allSettled([store.accounts.authorize(proof('lost'),device),auth.session('lost',100,1000),auth.redeem('g-lost',session('retry'))]);
  // Each of the three waits for a lock the confirmation holds.
  for(;;){const n=Number((await pool.query("SELECT count(*) AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'")).rows[0].n);if(n>=3)break;await new Promise(r=>setTimeout(r,5));}
  release();
  expect(await confirm).toBe('done');
  const [write,read,retry]=await late;
  expect(write).toMatchObject({status:'rejected',reason:{code:'unauthorized'}});
  expect(read).toEqual({status:'fulfilled',value:null});expect(retry).toEqual({status:'fulfilled',value:null});
  await expect(store.accounts.authorize(proof('here'),device)).resolves.toBeUndefined();
 });

 it('keeps device documents untouched and reserves cascading collection ownership',async()=>{
  await pool.query('TRUNCATE accounts,devices CASCADE');const d=await pool.query("INSERT INTO devices(secret_hash) VALUES('device-w2') RETURNING id");
  await pool.query("INSERT INTO docs(device_id,key,body,updated_at) VALUES($1,'streak:1','{\"cur\":3}',1)",[d.rows[0].id]);
  const before=(await pool.query('SELECT * FROM devices')).rows;const docs=(await pool.query('SELECT * FROM docs')).rows;
  const store=pgAuthStore(pool);await store.issue({hash:'g',email:'p@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);const a=(await store.redeem('g',{hash:'s',csrfHash:'c',now:100,idleMs:100,absoluteMs:200,requestHash:'r'}))!;
  expect((await pool.query('SELECT * FROM devices')).rows).toEqual(before);expect((await pool.query('SELECT * FROM docs')).rows).toEqual(docs);
  await pool.query("INSERT INTO account_collections(account_id,body) VALUES($1,'[]')",[a.accountId]);
  await pool.query('DELETE FROM accounts WHERE id=$1',[a.accountId]);expect((await pool.query('SELECT * FROM account_sessions')).rows).toEqual([]);expect((await pool.query('SELECT * FROM account_collections')).rows).toEqual([]);
 });
});
