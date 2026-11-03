import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import { accountHarness, accountSaveContract, collection } from './account-saves-contract';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits } from '../src/account-save-store';
let pool:pg.Pool;
beforeAll(async()=>{if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');pool=createPool(process.env.DATABASE_URL);await migrate(pool);});
afterAll(async()=>{await pool.end();});
accountSaveContract('postgres',async()=>{await pool.query('TRUNCATE accounts,devices,account_login_grants CASCADE');return accountHarness(pgStore(pool),pgAuthStore(pool));});
describe('223 postgres account revision CAS',()=>{
 it('rejects stale account selection instead of accepting client timestamp replacement',async()=>{
  await pool.query('TRUNCATE accounts,devices CASCADE');const hash=(s:string)=>createHash('sha256').update(s).digest('hex');const store=pgStore(pool);let token='';
  const app=await buildApp({store,hashSecret:hash,newSecret:()=>randomBytes(32).toString('hex'),auth:{store:pgAuthStore(pool),policy:loadAuthPolicy({}),mailer:{async sendLogin(_email,link){token=link.split('=')[1];}}}});
  await app.inject({method:'POST',url:'/account/login',headers:{origin:'https://wobble-beach.fun'},payload:{email:'p@example.com'}});
  const login=await app.inject({method:'POST',url:'/account/confirm',headers:{origin:'https://wobble-beach.fun','x-wobble-confirm':'1'},payload:{token}});
  await store.createDevice(hash('device'));
  const response=await app.inject({method:'POST',url:'/account/saves/select',headers:{origin:'https://wobble-beach.fun',cookie:String(login.headers['set-cookie']).split(';')[0],'x-csrf-token':login.json().csrfToken,authorization:'Bearer device'},payload:{local:[],accountRevision:7,deviceRevision:0,choice:'local'}});
  expect(response.statusCode).toBe(409);await app.close();
 });
});

describe('223 postgres transaction races',()=>{
 const fresh=async(options:Parameters<typeof pgStore>[1]={})=>{await pool.query('TRUNCATE accounts,devices,account_login_grants CASCADE');return accountHarness(pgStore(pool,options),pgAuthStore(pool));};
 const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};};
 it('waits for an arriving guest push, then refuses its stale displayed device revision without snapshots/linking',async()=>{
  const entered=deferred();const release=deferred();let hold=false;
  const f=await fresh({beforeCommit:async()=>{if(hold){entered.resolve();await release.promise;}}});
  await f.store.upsert(f.device,collection(1));const shown=await f.store.accounts.read(f.proof,f.device);hold=true;
  const push=f.store.upsert(f.device,[{...collection(2)[0],updatedAt:2}]);await entered.promise;
  let settled=false;const link=f.store.accounts.select(f.proof,f.device,{local:collection(3),accountRevision:0,deviceRevision:shown.device.revision,choice:'local'},limits).finally(()=>{settled=true;});
  const checked=expect(link).rejects.toMatchObject({code:'conflict'});
  await new Promise(r=>setTimeout(r,30));expect(settled).toBe(false);release.resolve();await push;await checked;
  expect((await f.store.accounts.read(f.proof,f.device)).account).toBeNull();expect((await pool.query('SELECT * FROM account_snapshots')).rowCount).toBe(0);
  expect((await f.store.since(f.device,0,500)).docs[0].body).toEqual({cur:2,best:2});
 });
 it('commits source snapshots and linking atomically before refusing a waiting guest upload',async()=>{
  const entered=deferred();const release=deferred();const f=await fresh({beforeAccountCommit:async operation=>{if(operation==='select'){entered.resolve();await release.promise;}}});
  await f.store.upsert(f.device,collection(1));
  const link=f.store.accounts.select(f.proof,f.device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits);await entered.promise;
  expect((await pool.query('SELECT * FROM account_collections')).rowCount).toBe(0);expect((await pool.query('SELECT * FROM account_snapshots')).rowCount).toBe(0);
  let settled=false;const push=f.store.upsert(f.device,[{...collection(3)[0],updatedAt:3}]).finally(()=>{settled=true;});const checked=expect(push).rejects.toMatchObject({code:'account-linked'});
  await new Promise(r=>setTimeout(r,30));expect(settled).toBe(false);release.resolve();await link;await checked;
  expect((await f.store.accounts.read(f.proof,f.device)).account).toEqual({collection:collection(2),revision:1});expect(await f.store.accounts.snapshots(f.proof,f.device)).toHaveLength(2);
 });
 it('rolls back a crash after archive/collection inserts before COMMIT, retaining the exact guest bytes',async()=>{
  const f=await fresh({beforeAccountCommit:async operation=>{if(operation==='select')throw new Error('injected commit crash');}});await f.store.upsert(f.device,collection(1));
  const before=(await pool.query('SELECT * FROM docs')).rows;
  await expect(f.store.accounts.select(f.proof,f.device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits)).rejects.toThrow('injected commit crash');
  expect((await pool.query('SELECT * FROM docs')).rows).toEqual(before);expect((await pool.query('SELECT * FROM account_collections')).rowCount).toBe(0);expect((await pool.query('SELECT * FROM account_snapshots')).rowCount).toBe(0);expect((await pool.query('SELECT account_id FROM devices')).rows[0].account_id).toBeNull();
 });
 it('checks live session after waiting for the account lock, refusing a revoked or newly expired session',async()=>{
  for(const revoke of [true,false]){
   const f=await fresh();expect(await f.auth.session(f.proof.sessionHash,f.proof.now(),100000)).not.toBeNull();
   const blocker=await pool.connect();await blocker.query('BEGIN');await blocker.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE',[f.proof.accountId]);
   const pending=f.store.accounts.select(f.proof,f.device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);const checked=expect(pending).rejects.toMatchObject({code:'unauthorized'});
   await new Promise(r=>setTimeout(r,30));if(revoke)await f.auth.revoke(f.proof.sessionHash);else f.advance(100000);
   await blocker.query('COMMIT');blocker.release();await checked;expect((await pool.query('SELECT * FROM account_collections')).rowCount).toBe(0);
  }
 });
 it('serializes a held restore against a simultaneous account push using the same revision',async()=>{
  const entered=deferred();const release=deferred();let hold=false;
  const f=await fresh({beforeAccountCommit:async operation=>{if(hold&&operation==='restore'){entered.resolve();await release.promise;}}});
  await f.store.upsert(f.device,collection(1));await f.store.accounts.select(f.proof,f.device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits);
  const old=(await f.store.accounts.snapshots(f.proof,f.device)).find(s=>JSON.stringify(s.collection)===JSON.stringify(collection(1)))!;hold=true;
  const restore=f.store.accounts.restore(f.proof,f.device,old.id,1,collection(3),limits);await entered.promise;
  const pushed=f.store.accounts.write(f.proof,f.device,collection(4),1,limits);const checked=expect(pushed).rejects.toMatchObject({code:'conflict'});release.resolve();await restore;await checked;
  expect((await f.store.accounts.read(f.proof,f.device)).account).toEqual({collection:collection(1),revision:2});expect((await f.store.accounts.snapshots(f.proof,f.device)).map(s=>s.collection)).toEqual(expect.arrayContaining([collection(1),collection(2),collection(3)]));
 });
});
