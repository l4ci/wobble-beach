import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
import { createPool, migrate } from '../src/db';
import { pgAuthStore } from '../src/pg-auth-store';
import { pgStore } from '../src/pg-store';
import { CloudUnavailableError } from '../src/store';
import { accountHarness, collection } from './account-saves-contract';

let observer:pg.Pool;
let operations:pg.Pool;
type Fixture=Awaited<ReturnType<typeof accountHarness>>;
beforeAll(async()=>{
 if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');
 observer=createPool(process.env.DATABASE_URL);await migrate(observer);
 // A leaked checkout makes the next public call time out, independently of observer/setup queries.
 operations=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:1000});
});
beforeEach(async()=>{await observer.query('TRUNCATE pending_account_deletions,accounts,devices,account_login_grants CASCADE');});
afterEach(async()=>{await observer.query('TRUNCATE pending_account_deletions');});
afterAll(async()=>{await operations.end();await observer.end();});

const fresh=(options:Parameters<typeof pgStore>[1]={})=>accountHarness(pgStore(operations,options),pgAuthStore(observer));
const settled=<T>(promise:Promise<T>):Promise<PromiseSettledResult<T>>=>promise.then<PromiseSettledResult<T>,PromiseSettledResult<T>>(value=>({status:'fulfilled',value}),reason=>({status:'rejected',reason}));
function released():void {expect(operations.waitingCount).toBe(0);expect(operations.idleCount).toBe(operations.totalCount);expect(operations.totalCount).toBe(1);}
async function state() {
 const collections=await observer.query('SELECT * FROM account_collections ORDER BY account_id');
 const replays=await observer.query('SELECT * FROM account_replays ORDER BY account_id,id');
 const docs=await observer.query('SELECT * FROM docs ORDER BY device_id,key');
 const devices=await observer.query('SELECT id,account_id,cloud_revision FROM devices ORDER BY id');
 return {collections:collections.rows,replays:replays.rows,docs:docs.rows,devices:devices.rows};
}
async function waitForBlock(operationPid:number,blockerPid:number):Promise<void> {
 await expect.poll(async()=>{
  const row=await observer.query<{blocked:boolean}>('SELECT $2::int=ANY(pg_blocking_pids($1::int)) AS blocked',[operationPid,blockerPid]);
  return row.rows[0]!.blocked;
 },{timeout:5000,interval:10}).toBe(true);
}
const callers=[
 {name:'save select',run:(f:Fixture,proof=f.proof,device=f.device)=>f.store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:0,choice:'local'},limits)},
 {name:'replay put',run:(f:Fixture,proof=f.proof,device=f.device)=>f.store.replays.putAccount(proof,device,'new',{names:['A','B']})},
];

describe.each(callers)('478 authenticated PostgreSQL $name',caller=>{
 for(const lock of ['account','device'] as const){
  for(const invalidation of ['revoke','idle expiry','absolute expiry'] as const){
   it(`rejects ${invalidation} after a confirmed ${lock} lock wait without writes`,async()=>{
    const f=await fresh();
    // Isolate absolute expiry from idle expiry instead of letting the earlier idle boundary prove both.
    if(invalidation==='absolute expiry')await observer.query('UPDATE account_sessions SET idle_at=300100 WHERE token_hash=$1',[f.proof.sessionHash]);
    const before=await state();
    const operationPid=(await operations.query<{pid:number}>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
    const blocker=await observer.connect();let pending:Promise<PromiseSettledResult<unknown>>|undefined;
    try{
     await blocker.query('BEGIN');
     const blockerPid=(await blocker.query<{pid:number}>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
     if(lock==='account')await blocker.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE',[f.proof.accountId]);
     else await blocker.query('SELECT id FROM devices WHERE id=$1 FOR UPDATE',[f.device]);
     pending=settled<unknown>(caller.run(f));
     await waitForBlock(operationPid,blockerPid);
     if(invalidation==='revoke')await f.auth.revoke(f.proof.sessionHash);
     else f.advance(invalidation==='idle expiry'?100000:200000);
     await blocker.query('COMMIT');
     expect(await pending).toMatchObject({status:'rejected',reason:{code:'unauthorized'}});
     expect(await state()).toEqual(before);released();
    }finally{await blocker.query('ROLLBACK');blocker.release();await pending;}
   });
  }
 }

 it('rejects a deletion fence committed while waiting for the account lock',async()=>{
  const f=await fresh();const before=await state();
  const operationPid=(await operations.query<{pid:number}>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
  const blocker=await observer.connect();let pending:Promise<PromiseSettledResult<unknown>>|undefined;
  try{
   await blocker.query('BEGIN');
   const blockerPid=(await blocker.query<{pid:number}>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
   await blocker.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE',[f.proof.accountId]);
   await blocker.query('INSERT INTO pending_account_deletions(account_id,device_hashes) VALUES($1,$2)',[f.proof.accountId,[]]);
   pending=settled<unknown>(caller.run(f));await waitForBlock(operationPid,blockerPid);await blocker.query('COMMIT');
   const result=await pending;expect(result).toMatchObject({status:'rejected',reason:expect.any(CloudUnavailableError)});
   expect(await state()).toEqual(before);released();
  }finally{await blocker.query('ROLLBACK');blocker.release();await pending;}
 });

 it('rejects a pending fence at entry and recovers on the same connection after it clears',async()=>{
  const f=await fresh();const before=await state();
  await observer.query('INSERT INTO pending_account_deletions(account_id,device_hashes) VALUES($1,$2)',[f.proof.accountId,[]]);
  await expect(caller.run(f)).rejects.toBeInstanceOf(CloudUnavailableError);expect(await state()).toEqual(before);released();
  await observer.query('DELETE FROM pending_account_deletions WHERE account_id=$1',[f.proof.accountId]);
  await caller.run(f);released();
 });

 it('rejects missing account/device, wrong session and foreign ownership without writes, then accepts a valid call',async()=>{
  const f=await fresh();const foreign=await f.other();
  await observer.query('UPDATE devices SET account_id=$2 WHERE id=$1',[f.device,foreign.accountId]);
  const before=await state();
  const missing='00000000-0000-0000-0000-000000000000';
  const attempts:[AccountProof,string,string][]=[
   [{...f.proof,accountId:missing},f.device,'unauthorized'],
   [f.proof,missing,'unauthorized'],
   [{...f.proof,sessionHash:'wrong'},f.device,'unauthorized'],
   [f.proof,f.device,'account-linked'],
  ];
  for(const [proof,device,code]of attempts){await expect(caller.run(f,proof,device)).rejects.toMatchObject({code});expect(await state()).toEqual(before);released();}
  await observer.query('UPDATE devices SET account_id=NULL WHERE id=$1',[f.device]);
  await caller.run(f);released();
 });
});

describe('478 PostgreSQL rollback and adapter policy',()=>{
 it('rolls back a one-shot save hook crash, retains exact guest bytes and permits retry on its only connection',async()=>{
  let fail=true;
  const f=await fresh({beforeAccountCommit:async operation=>{if(operation==='select'&&fail){fail=false;throw new Error('injected commit crash');}}});
  await f.store.upsert(f.device,collection(1));const before=await state();
  const select=()=>f.store.accounts.select(f.proof,f.device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits);
  await expect(select()).rejects.toThrow('injected commit crash');expect(await state()).toEqual(before);released();
  expect(await select()).toEqual({collection:collection(2),revision:1});released();
  expect((await f.store.accounts.read(f.proof,f.device)).device.linked).toBe(true);
  expect((await f.store.accounts.read(f.proof,f.device)).account).toEqual({collection:collection(2),revision:1});released();
 });

 it('rolls back a replay insert when eviction fails, preserves all old rows and permits retry on its only connection',async()=>{
  const f=await fresh();
  await f.store.replays.putAccount(f.proof,f.device,'old',{sentinel:true});f.advance(1);
  for(let i=0;i<19;i++)await f.store.replays.putAccount(f.proof,f.device,`r${i}`,{index:i});
  const before=await state();expect(before.replays).toHaveLength(20);
  try{
   await observer.query(`CREATE FUNCTION reject_478_eviction() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id='old' THEN RAISE EXCEPTION 'injected eviction crash'; END IF; RETURN OLD; END $$`);
   await observer.query('CREATE TRIGGER reject_478_eviction BEFORE DELETE ON account_replays FOR EACH ROW EXECUTE FUNCTION reject_478_eviction()');
   f.advance(1);
   await expect(f.store.replays.putAccount(f.proof,f.device,'new',{new:true})).rejects.toThrow('injected eviction crash');
   expect(await state()).toEqual(before);released();
  }finally{
   await observer.query('DROP TRIGGER IF EXISTS reject_478_eviction ON account_replays');
   await observer.query('DROP FUNCTION IF EXISTS reject_478_eviction()');
  }
  await f.store.replays.putAccount(f.proof,f.device,'new',{new:true});released();
  const rows=await f.store.replays.listAccount(f.proof,f.device);expect(rows).toHaveLength(20);expect(rows.some(row=>row.id==='old')).toBe(false);expect(rows.some(row=>row.id==='new')).toBe(true);released();
 });

 it('keeps linked-save policy local while unlinked devices can use every replay operation',async()=>{
  const f=await fresh();
  await expect(f.store.accounts.write(f.proof,f.device,collection(1),0,limits)).rejects.toMatchObject({code:'device-unlinked'});
  await f.store.replays.putAccount(f.proof,f.device,'unlinked',{value:1});
  expect(await f.store.replays.readAccount(f.proof,f.device,'unlinked')).toEqual({body:{value:1}});
  expect((await f.store.replays.listAccount(f.proof,f.device)).map(row=>row.id)).toEqual(['unlinked']);
  await f.store.replays.deleteAccount(f.proof,f.device,'unlinked');expect(await f.store.replays.listAccount(f.proof,f.device)).toEqual([]);
  expect((await f.store.accounts.read(f.proof,f.device)).device.linked).toBe(false);released();
 });

 it('calls the existing hook for every save operation with its operation/account/device, before committing writes',async()=>{
  const calls:[string,string,string][]=[];
  const f=await fresh({beforeAccountCommit:async(operation,accountId,device)=>{
   calls.push([operation,accountId,device]);
   if(operation==='select'){expect((await observer.query('SELECT * FROM account_collections')).rowCount).toBe(0);}
  }});
  await f.store.accounts.read(f.proof,f.device);
  await f.store.accounts.select(f.proof,f.device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
  await f.store.accounts.write(f.proof,f.device,collection(2),1,limits);
  expect(calls).toEqual(['read','select','write'].map(operation=>[operation,f.proof.accountId,f.device]));released();
 });
});

describe('817 read-only account saves share their row locks',()=>{
 it('two reads of one account run together while a write waits for them; poll takes the same shared locks',async()=>{
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4,connectionTimeoutMillis:2000});
  let hold:(()=>void)|undefined;let held=0;const gate=new Promise<void>(resolve=>{hold=resolve;});
  try{
   const f=await accountHarness(pgStore(pool,{beforeAccountCommit:async operation=>{if(operation==='read'){held++;await gate;}}}),pgAuthStore(observer));
   // Reader one stops right before COMMIT, still holding its locks.
   const first=settled(f.store.accounts.read(f.proof,f.device));
   await expect.poll(()=>held,{timeout:5000,interval:10}).toBe(1);
   // A second reader and a poll (both FOR SHARE) finish while the first is open.
   const second=await f.store.accounts.poll(f.proof,f.device,{account:null,device:99,linked:false});
   expect(second).toMatchObject({account:null,device:{revision:0,linked:false}});
   expect(await f.store.accounts.poll(f.proof,f.device,{account:null,device:0,linked:false})).toEqual({unchanged:true});
   // A writer (FOR UPDATE) waits behind the open reader.
   let written=false;
   const write=settled(f.store.accounts.select(f.proof,f.device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits).then(r=>{written=true;return r;}));
   await new Promise(resolve=>setTimeout(resolve,150));
   expect(written).toBe(false);
   hold?.();
   expect((await first).status).toBe('fulfilled');expect((await write).status).toBe('fulfilled');expect(written).toBe(true);
  }finally{hold?.();await pool.end();}
 });

 it('2787 replay reads of one account hold their account locks together',async()=>{
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4,connectionTimeoutMillis:2000});
  const blocker=await observer.connect();let reads:Promise<PromiseSettledResult<unknown>>[]=[];
  try{
   const f=await accountHarness(pgStore(pool),pgAuthStore(observer));
   await f.store.replays.putAccount(f.proof,f.device,'r1',{value:1});
   // The replay table is held, so every read stops after its account locks: all four get there only when none waits for another.
   await blocker.query('BEGIN');await blocker.query('LOCK TABLE account_replays IN ACCESS EXCLUSIVE MODE');
   const pid=(await blocker.query<{pid:number}>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
   const {replays}=f.store;
   reads=[replays.listAccount(f.proof,f.device),replays.readAccount(f.proof,f.device,'r1'),replays.listAccount(f.proof,f.device),replays.readAccount(f.proof,f.device,'r1')].map(p=>settled<unknown>(p));
   await expect.poll(async()=>(await observer.query<{n:number}>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))',[pid])).rows[0]!.n,{timeout:5000,interval:10}).toBe(4);
   await blocker.query('COMMIT');
   const list={status:'fulfilled',value:[{id:'r1'}]},read={status:'fulfilled',value:{body:{value:1}}};
   expect(await Promise.all(reads)).toMatchObject([list,read,list,read]);
  }finally{await blocker.query('ROLLBACK');blocker.release();await Promise.all(reads);await pool.end();}
 });
});
