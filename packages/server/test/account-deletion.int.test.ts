import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp, type AppDeps } from '../src/app';
import { testApp } from './test-app';
import { createPool, migrate } from '../src/db';
import { pgStore, type PgStoreOptions } from '../src/pg-store';
import { pgAuthStore, type PgAuthStoreOptions } from '../src/pg-auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import { initializeDeletionJournal, readDeletionJournal } from '../src/deletion-journal';
import { DELETION_JOURNAL_LOCK, fileDeletionJournal } from '../src/deletion-store';
import type { AccountDeletionDeps } from '../src/routes/account-deletion';
import { prepareCloud } from '../src/cloud-startup';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
import { collection } from './account-saves-contract';
import { leftoverRows, seedEconomyRows, unseededTables } from './deletion-coverage';
import { dropDatabase } from './throwaway-database';
const origin='https://wobble-beach.gg';const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
let pool:pg.Pool;const apps:Awaited<ReturnType<typeof buildApp>>[]=[];const dirs:string[]=[];
beforeAll(async()=>{if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');pool=createPool(process.env.DATABASE_URL);await migrate(pool);});
afterEach(async()=>{await Promise.all(apps.splice(0).map(app=>app.close()));await Promise.all(dirs.splice(0).map(dir=>rm(dir,{recursive:true,force:true})));await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens CASCADE');});
// Restore databases are dropped after the file, not in the test's finally (#1782): a slow drop no longer counts against the test's
// timeout, and a failed drop is reported beside the test's own result instead of replacing it.
const databases:string[]=[];
afterAll(async()=>{try{for(const name of databases.splice(0))await dropDatabase(pool,name);}finally{await pool.end();}},120000);
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};};
async function fresh(options:{store?:PgStoreOptions;auth?:PgAuthStoreOptions;hooks?:Partial<AccountDeletionDeps>}={}){
 await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens CASCADE');
 const dir=await mkdtemp(join(tmpdir(),'wobble-pg-delete-w2-'));dirs.push(dir);const path=join(dir,'journal');await initializeDeletionJournal(path);
 const store=pgStore(pool,options.store);const auth=pgAuthStore(pool,options.auth);let now=1000;
 await auth.issue({hash:hash('first-link'),email:'p@example.com',accountId:null,expiresAt:1000000,requestHash:'r'},now);
 await auth.issue({hash:hash('precreation-unused'),email:'p@example.com',accountId:null,expiresAt:1000000,requestHash:'r'},now);
 const secret='session-one';const csrf=hash('csrf:'+secret);
 const account=(await auth.redeem(hash('first-link'),{hash:hash(secret),csrfHash:hash(csrf),now,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
 await pool.query('INSERT INTO account_numbers(number,account_id) VALUES(4821,$1)',[account.accountId]);
 const proof:AccountProof={accountId:account.accountId,sessionHash:hash(secret),now:()=>now};
 const first=await store.createDevice(hash('device-one'));await store.upsert(first,collection(1));await store.accounts.select(proof,first,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits);
 await store.replays.putAccount(proof,first,'replay',{names:['A','B']});
 // Match tickets (#1078): one A issued, one A is the opponent of, one that belongs to a bystander account. Each has a result row.
 await auth.issue({hash:hash('bystander-link'),email:'q@example.com',accountId:null,expiresAt:1000000,requestHash:'r'},now);
 const bystander=(await auth.redeem(hash('bystander-link'),{hash:hash('bystander-session'),csrfHash:hash('c'),now,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
 for(const [id,owner,opponent,mode] of [['t-own',account.accountId,null,'bot'],['t-opponent',bystander.accountId,account.accountId,'online'],['t-bystander',bystander.accountId,null,'bot']] as const){
  await pool.query("INSERT INTO match_tickets(id,account_id,opponent_account_id,mode,rules,seed,initial_frame,version,status,issued_at,expires_at,closed_at,declared_loadout,declared_quest_period,opponent_declared_loadout,opponent_declared_quest_period) VALUES($1,$2,$3,$4,'{}',1,0,'v','settled',1,2,2,'{\"skin\":\"plain\"}','{\"daily\":\"2026-11-19\"}',CASE WHEN $3::uuid IS NULL THEN NULL ELSE '{\"skin\":\"spiky\"}'::jsonb END,CASE WHEN $3::uuid IS NULL THEN NULL ELSE '{\"daily\":\"2026-11-19\"}'::jsonb END)",[id,owner,opponent,mode]);
  await pool.query("INSERT INTO match_results(ticket_id,mode,version,winner,result,ticks,checksum,digest,verified_at) VALUES($1,$2,'v',0,'{}',1,1,'\\x00',2)",[id,mode]);
  // Slice 3's columns filled (checkpoints of both seats, a seat's log facts, the mutual state, a deadline, the join time,
  // presence, a marker, a divergence, a closing record): they go with the ticket rows.
  await pool.query("UPDATE match_tickets SET checkpoints='[[{\"tick\":30,\"digest\":\"00000000000000000000000000000001\",\"at\":1}],[{\"tick\":30,\"digest\":\"00000000000000000000000000000001\",\"at\":1}]]', ends='[{\"at\":1,\"length\":30,\"checksum\":1,\"finished\":false,\"trail\":\"AQAAAA==\",\"chain\":\"AAAAAAAAAAAAAAAAAAAAAQ==\",\"events\":[]},null]', mutual='{\"tick\":30,\"digest\":\"00000000000000000000000000000001\"}', due_at=5, joined_at=1, seen='[1,2]', received='[[{\"id\":\"r\",\"at\":2,\"length\":30}],[]]', evidence_at=2, diverged='{\"tick\":60,\"at\":2,\"firstSeat\":0}', closing='{\"rule\":6,\"tail\":null,\"seen\":[1,2],\"outlasted\":null,\"diverged\":null}' WHERE id=$1",[id]);
 }
 // Shadow ledger (#1343): bookings of A's profile and of the bystander's from the ticket A was the opponent of. Only A's go.
 for(const [owner,profile] of [[account.accountId,'p-a'],[bystander.accountId,'p-b']] as const){
  await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,'t-opponent','match',5,10,1,2)",[owner,profile]);
  // #1424: both seats' rating step of the ranked ticket between them; the deleted account's goes, the bystander's stays.
  await pool.query("INSERT INTO rating_changes(ticket_id,account_id,rating_before,rating_after,games,created_at) VALUES('t-opponent',$1,1000,1020,1,2)",[owner]);
  await pool.query("INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,5,10,5,1,1,2)",[owner,profile]);
 }
 const second=await store.createDevice(hash('device-two'));await store.upsert(second,collection(3));await store.accounts.select(proof,second,{local:collection(3),accountRevision:1,deviceRevision:1,choice:'account'},limits);await store.accounts.write(proof,first,collection(4),2,limits);
 const unrelated=await store.createDevice(hash('unrelated'));await store.upsert(unrelated,collection(9));
 await auth.issue({hash:hash('bound-unused'),email:'p@example.com',accountId:account.accountId,expiresAt:1000000,requestHash:'r'},now);
 // Historical ownerless grants are invalidated by migration; this remaining grant has its original owner and a browser binding.
 await pool.query('INSERT INTO account_login_grants(token_hash,email,account_id,expires_at,auth_epoch,request_hash) VALUES($1,$2,$3,$4,0,$5)',[hash('legacy-null-unused'),'p@example.com',account.accountId,1000000,'r']);
 await auth.issueDeletion(hash('delete-spare'),proof,1000000);await auth.issueDeletion(hash('delete-token'),proof,1000000);
 const mails:string[]=[];
 const headers={origin,cookie:'wobble_session='+secret,'x-csrf-token':csrf,authorization:'Bearer device-one'};
 let primary=true;
 const makeApp=async(db=pool,hooks:Partial<AccountDeletionDeps>={})=>{
  const initial=primary&&db===pool;primary=false;
  const deps:AppDeps={store:initial?store:pgStore(db),hashSecret:hash,newSecret:()=>randomBytes(32).toString('hex'),deletion:{journalPath:path,retryDelaysMs:[],...hooks},now:()=>now,auth:{store:initial?auth:pgAuthStore(db),policy:loadAuthPolicy({AUTH_REQUESTS_PER_IP:'100',AUTH_REQUESTS_PER_ADDRESS:'20',AUTH_SESSION_PER_IP:'1000',AUTH_SESSION_PER_SESSION:'1000'}),mailer:{async sendSignOutCode(){},async sendLogin(_email,link){mails.push(link);}}}};
  const app=await testApp(deps);apps.push(app);return app;
 };
 const app=await makeApp(pool,options.hooks);
 const remove=()=>app.inject({method:'POST',url:'/account/delete',headers,payload:{token:'delete-token',confirm:true}});
 return {app,makeApp,store,auth,path,dir,proof,first,second,unrelated,headers,mails,remove,advance:(n:number)=>{now+=n;}};
}
async function assertPurged(db:pg.Pool,id:string):Promise<void>{
 expect((await db.query('SELECT * FROM account_numbers WHERE number=4821')).rows).toEqual([{number:4821,account_id:null}]);
 // Sole-account tickets go; shared tickets keep the surviving seat and gameplay evidence without the deleted seat's claims.
 expect((await db.query('SELECT count(*)::int AS n FROM match_tickets WHERE account_id=$1 OR opponent_account_id=$1',[id])).rows[0].n,'match_tickets').toBe(0);
 expect((await db.query("SELECT count(*)::int AS n FROM match_results WHERE ticket_id='t-own'")).rows[0].n,'match_results').toBe(0);
 expect((await db.query("SELECT count(*)::int AS n FROM match_tickets WHERE id='t-bystander' AND checkpoints IS NOT NULL AND ends IS NOT NULL AND mutual IS NOT NULL AND due_at=5 AND joined_at=1 AND seen IS NOT NULL AND received IS NOT NULL AND diverged IS NOT NULL AND closing IS NOT NULL AND evidence_at=2")).rows[0].n,'bystander ticket with its slice 3 columns').toBe(1);
 expect((await db.query("SELECT count(*)::int AS n FROM match_tickets WHERE id='t-opponent' AND opponent_account_id IS NULL AND opponent_profile_id IS NULL AND opponent_declared_loadout IS NULL AND opponent_declared_quest_period IS NULL AND checkpoints IS NOT NULL AND mutual IS NOT NULL")).rows[0].n,'shared ticket without deleted identity').toBe(1);
 expect((await db.query("SELECT count(*)::int AS n FROM match_results WHERE ticket_id='t-opponent'")).rows[0].n,'shared result').toBe(1);
 expect((await db.query("SELECT count(*)::int AS n FROM match_results WHERE ticket_id='t-bystander'")).rows[0].n,'bystander result').toBe(1);
 expect((await db.query("SELECT count(*)::int AS n FROM ledger_entries WHERE profile_id='p-b'")).rows[0].n,'bystander ledger entry').toBe(1);
 expect((await db.query("SELECT count(*)::int AS n FROM ledger_balances WHERE profile_id='p-b'")).rows[0].n,'bystander ledger balance').toBe(1);
 expect((await db.query("SELECT count(*)::int AS n FROM rating_changes WHERE account_id<>$1 AND ticket_id='t-opponent'",[id])).rows[0].n,'bystander rating step').toBe(1);
 for(const table of ['account_replays','accounts','account_collections','account_sessions','account_deletion_grants','account_redeemed_grants','pending_account_deletions','ledger_entries','ledger_balances','rating_changes']){
  const key=table==='accounts'?'id':'account_id';expect((await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${key}=$1`,[id])).rows[0].n,table).toBe(0);
 }
 expect((await db.query("SELECT count(*)::int AS n FROM account_login_grants WHERE email='p@example.com'")).rows[0].n).toBe(0);
 expect((await db.query('SELECT count(*)::int AS n FROM devices WHERE secret_hash=ANY($1::text[])',[[hash('device-one'),hash('device-two')]])).rows[0].n).toBe(0);
 expect((await db.query('SELECT count(*)::int AS n FROM docs d JOIN devices v ON v.id=d.device_id WHERE v.secret_hash=ANY($1::text[])',[[hash('device-one'),hash('device-two')]])).rows[0].n).toBe(0);
 expect((await db.query('SELECT token_hash FROM revoked_device_tokens ORDER BY token_hash')).rows.map(r=>r.token_hash)).toEqual([hash('device-one'),hash('device-two')].sort());
}
describe('223 PostgreSQL deletion and replicas',()=>{
 it('purges every account/cloud/auth scope and returns410 to both old clients while unrelated guests survive',async()=>{
  const f=await fresh();expect((await f.remove()).statusCode).toBe(204);await assertPurged(pool,f.proof.accountId);
  for(const token of ['device-one','device-two'])for(const [method,url,payload]of [['GET','/v4/sync',undefined],['POST','/v4/sync',{docs:collection(5)}],['GET','/v4/account/saves',undefined],['POST','/account/delete',{token:'delete-token',confirm:true}]] as const){const r=await f.app.inject({method,url,headers:{...f.headers,authorization:'Bearer '+token},...(payload?{payload}:{})});expect(r.statusCode).toBe(410);expect(r.json()).toEqual({error:'cloud-deleted'});}
  expect(await f.auth.redeem(hash('precreation-unused'),{hash:hash('stolen-session'),csrfHash:'c',now:1000,idleMs:1000,absoluteMs:2000,requestHash:'r'})).toBeNull();expect(await f.auth.redeem(hash('bound-unused'),{hash:hash('stolen-session'),csrfHash:'c',now:1000,idleMs:1000,absoluteMs:2000,requestHash:'r'})).toBeNull();
  expect((await f.store.since(f.unrelated,0,500)).docs).toEqual(collection(9));expect(await readDeletionJournal(f.path)).toEqual([{accountId:f.proof.accountId,deviceHashes:[hash('device-one'),hash('device-two')].sort()}]);
 });
 it('fences a second live replica while blocked after fsync and after failure, denying reads/writes/grants until replay',async()=>{
  const entered=deferred(),release=deferred();const f=await fresh({hooks:{beforePurge:async()=>{entered.resolve();await release.promise;throw new Error('crash before purge');}}});
  const pending=f.remove();await entered.promise;const replica=await f.makeApp();
  for(const [method,url,payload]of [['GET','/account',undefined],['GET','/v4/account/saves',undefined],['PUT','/v4/account/saves',{collection:collection(8),revision:3}]] as const)expect((await replica.inject({method,url,headers:f.headers,...(payload?{payload}:{})})).statusCode).toBe(503);
  expect((await replica.inject({url:'/v4/sync',headers:{authorization:'Bearer unrelated'}})).statusCode).toBe(200);expect((await replica.inject({method:'POST',url:'/devices'})).statusCode).toBe(201);
  let issued=false;const login=replica.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'p@example.com'}}).then(r=>{issued=true;return r;});
  await new Promise(r=>setTimeout(r,30));expect(issued).toBe(false);expect(f.mails).toHaveLength(0);release.resolve();expect((await pending).statusCode).toBe(503);expect((await login).statusCode).toBe(503);expect(f.mails).toHaveLength(0);
  expect((await replica.inject({url:'/v4/sync',headers:{authorization:'Bearer device-one'}})).statusCode).toBe(503);expect((await pool.query('SELECT * FROM pending_account_deletions')).rowCount).toBe(1);
  expect(await prepareCloud(pgStore(pool),f.path)).toBe(true);await assertPurged(pool,f.proof.accountId);expect((await replica.inject({url:'/v4/sync',headers:{authorization:'Bearer device-one'}})).statusCode).toBe(410);expect((await f.app.inject({method:'POST',url:'/devices'})).statusCode).toBe(503);
 });
 it('retains a committed cross-replica fence when the purge transaction rolls back after data deletion',async()=>{
  const f=await fresh({hooks:{beforePurgeCommit:async()=>{throw new Error('rollback after SQL deletes');}}});const before=(await pool.query('SELECT * FROM docs ORDER BY device_id,key')).rows;
  expect((await f.remove()).statusCode).toBe(503);expect((await pool.query('SELECT * FROM docs ORDER BY device_id,key')).rows).toEqual(before);expect((await pool.query('SELECT id FROM accounts WHERE id=$1',[f.proof.accountId])).rowCount).toBe(1);
  const replica=await f.makeApp();expect((await replica.inject({method:'PUT',url:'/v4/account/saves',headers:f.headers,payload:{collection:collection(5),revision:3}})).statusCode).toBe(503);expect((await replica.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'p@example.com'}})).statusCode).toBe(503);
  expect(await prepareCloud(pgStore(pool),f.path)).toBe(true);await assertPurged(pool,f.proof.accountId);
 });
 it('3154 finishes an interrupted deletion automatically',async()=>{
  const f=await fresh({hooks:{retryDelaysMs:[50,200,1000],beforePurge:async()=>{
   const cut=await pool.query("SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype='advisory' AND granted AND objid=$1 AND database=(SELECT oid FROM pg_database WHERE datname=current_database())",[DELETION_JOURNAL_LOCK]);
   expect(cut.rowCount).toBe(1);
  }}});
  expect((await f.remove()).statusCode).toBe(503);
  await vi.waitFor(async()=>{expect((await f.app.inject({url:'/healthz'})).json()).toMatchObject({cloud:true});},{timeout:4000});
  await assertPurged(pool,f.proof.accountId);expect(await readDeletionJournal(f.path)).toHaveLength(1);
  expect((await f.app.inject({url:'/v4/sync',headers:{authorization:'Bearer device-one'}})).statusCode).toBe(410);
  expect((await f.app.inject({url:'/v4/sync',headers:{authorization:'Bearer unrelated'}})).statusCode).toBe(200);
 });
 it('replays safely after commit-before-response failure and keeps latest journal data outside DB state',async()=>{
  const f=await fresh({hooks:{afterCommit:async()=>{throw new Error('lost reply');}}});expect((await f.remove()).statusCode).toBe(503);await assertPurged(pool,f.proof.accountId);
  expect(await prepareCloud(pgStore(pool),f.path)).toBe(true);expect(await prepareCloud(pgStore(pool),f.path)).toBe(true);expect(await readDeletionJournal(f.path)).toHaveLength(1);
  const replica=await f.makeApp();expect((await replica.inject({url:'/v4/sync',headers:{authorization:'Bearer device-one'}})).statusCode).toBe(410);
 });
 it('serializes deletion with held account pushes',async()=>{
  for(const operation of ['write']){
   const entered=deferred(),release=deferred();let hold=false;const f=await fresh({store:{beforeAccountCommit:async op=>{if(hold&&op===operation){entered.resolve();await release.promise;}}}});hold=true;
   const work=f.store.accounts.write(f.proof,f.first,collection(5),3,limits);
   await entered.promise;const deletion=f.remove();release.resolve();await work;expect((await deletion).statusCode).toBe(204);await assertPurged(pool,f.proof.accountId);
  }
 });
 it('includes a guest upload and membership link already in flight before the deletion fence',async()=>{
  const entered=deferred(),release=deferred();let hold=false;const f=await fresh({store:{beforeCommit:async()=>{if(hold){entered.resolve();await release.promise;}}}});const third=await f.store.createDevice(hash('device-third'));hold=true;
  const upload=f.store.upsert(third,collection(6));await entered.promise;
  const link=f.store.accounts.select(f.proof,third,{local:collection(7),accountRevision:3,deviceRevision:1,choice:'account'},limits);
  for(let attempts=0;attempts<100;attempts++){const waiting=await pool.query("SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'SELECT account_id,cloud_revision FROM devices%'");if(waiting.rowCount)break;if(attempts===99)throw new Error('link did not reach its device lock');await new Promise(r=>setTimeout(r,5));}
  const deletion=f.remove();release.resolve();await upload;await link;expect((await deletion).statusCode).toBe(204);await expect(f.store.deviceBySecretHash(hash('device-third'))).rejects.toThrow('cloud-deleted');
 });
 it('serializes already-running login issuance/redemption, removing their new grants/sessions too',async()=>{
  for(const operation of ['issue','redeem'] as const){
   const entered=deferred(),release=deferred();let hold=false;const f=await fresh({auth:{beforeCommit:async op=>{if(hold&&op===operation){entered.resolve();await release.promise;}}}});hold=true;
   const login=operation==='issue'?f.auth.issue({hash:hash('inflight-grant'),email:'p@example.com',accountId:f.proof.accountId,expiresAt:1000000,requestHash:'r'},1000):f.auth.redeem(hash('bound-unused'),{hash:hash('inflight-session'),csrfHash:'c',now:1000,idleMs:100000,absoluteMs:200000,requestHash:'r'});
   await entered.promise;const deletion=f.remove();release.resolve();await login;expect((await deletion).statusCode).toBe(204);await assertPurged(pool,f.proof.accountId);
   expect(await f.auth.redeem(hash('inflight-grant'),{hash:hash('later-session'),csrfHash:'c',now:1000,idleMs:1000,absoluteMs:2000,requestHash:'r'})).toBeNull();expect(await f.auth.session(hash('inflight-session'),1000,1000)).toBeNull();
  }
 });
 it('rechecks a pending fence after an auth session read waited on the confirmation transaction',async()=>{
  const f=await fresh();const blocker=await pool.connect();await blocker.query('BEGIN');
  await blocker.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE',[f.proof.accountId]);await blocker.query('SELECT token_hash FROM account_sessions WHERE token_hash=$1 FOR UPDATE',[f.proof.sessionHash]);
  await blocker.query('INSERT INTO pending_account_deletions(account_id,device_hashes) VALUES($1,$2)',[f.proof.accountId,[hash('device-one'),hash('device-two')]]);
  let settled=false;const pending=f.app.inject({url:'/account',headers:{cookie:f.headers.cookie}}).then(r=>{settled=true;return r;});
  await new Promise(r=>setTimeout(r,30));expect(settled).toBe(false);await blocker.query('COMMIT');blocker.release();expect((await pending).statusCode).toBe(503);
  expect(await prepareCloud(pgStore(pool),f.path)).toBe(true);await assertPurged(pool,f.proof.accountId);
 });
 it('keeps production cloud/auth closed for missing or corrupt journals without creating a replacement',async()=>{
  const f=await fresh();expect(await prepareCloud(pgStore(pool),join(f.dir,'missing'))).toBe(false);
  const ready=false;const app=await testApp({store:pgStore(pool),cloudReady:()=>ready});apps.push(app);
  for(const [method,url]of [['POST','/devices'],['GET','/v4/sync'],['GET','/account']]as const)expect((await app.inject({method,url})).statusCode).toBe(503);expect((await app.inject({url:'/unknown'})).statusCode).toBe(404);
 });
});

// pnpm check:int sets WB_INT_REQUIRE_RESTORE: the restore tests then fail loudly instead of skipping.
if(process.env.WB_INT_REQUIRE_RESTORE&&!process.env.RESTORE_PG_CONTAINER)throw new Error('WB_INT_REQUIRE_RESTORE is set but RESTORE_PG_CONTAINER is missing');
// These two keep a throwaway database, not a throwaway schema (throwaway-schema.ts, #1504): pg_dump names every object public.<name>
// and empties search_path, and neither psql nor pg_restore can map a schema onto another. A schema would need a rewritten dump,
// and the point of the tests is to restore the actual pg_dump bytes.
describe('223 real PostgreSQL snapshot restore with external journal',()=>{
 it.runIf(!!process.env.RESTORE_PG_CONTAINER)('revokes both preconfirmation links after actual SQL restore without retaining the deleted email',async()=>{
  await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens CASCADE');
  const dir=await mkdtemp(join(tmpdir(),'wobble-preconfirmation-w2-'));dirs.push(dir);const path=join(dir,'journal');await initializeDeletionJournal(path);
  const auth=pgAuthStore(pool);const email='preconfirmation@example.com';const tokens=['first-preconfirmation','unused-preconfirmation'];
  for(const token of tokens)await auth.issue({hash:hash(token),email,accountId:null,expiresAt:1000000,requestHash:'r'},1000);
  expect(await auth.accountByEmail(email)).toBeNull();
  const container=process.env.RESTORE_PG_CONTAINER!;const source=new URL(process.env.DATABASE_URL!);const user=decodeURIComponent(source.username);
  const snapshot=execFileSync('docker',['exec',container,'pg_dump','-U',user,'-d',decodeURIComponent(source.pathname.slice(1)),'--no-owner','--no-privileges'],{encoding:'utf8',maxBuffer:16*1024*1024});
  const account=(await auth.redeem(hash(tokens[0]!),{hash:hash('preconfirmation-session'),csrfHash:'c',now:1000,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
  const proof:AccountProof={accountId:account.accountId,sessionHash:hash('preconfirmation-session'),now:()=>1000};
  await auth.issueDeletion(hash('preconfirmation-delete'),proof,1000000);
  await pgStore(pool).deletions.delete(proof,hash('preconfirmation-delete'),fileDeletionJournal(path));
  expect(await readDeletionJournal(path)).toEqual([{accountId:account.accountId,deviceHashes:[]}]);
  expect(await readFile(path,'utf8')).not.toContain(email);
  const database='wobble_preconfirmation_'+randomBytes(6).toString('hex')+'_w2';await pool.query(`CREATE DATABASE ${database}`);databases.push(database);let restored:pg.Pool|undefined;
  try{
   execFileSync('docker',['exec','-i',container,'psql','-U',user,'-d',database,'-v','ON_ERROR_STOP=1'],{input:snapshot,encoding:'utf8',maxBuffer:16*1024*1024});
   const url=new URL(source);url.pathname='/'+database;restored=createPool(url.toString());
   expect((await restored.query('SELECT * FROM account_sessions')).rowCount).toBe(0);
   expect((await restored.query('SELECT * FROM account_login_grants WHERE email=$1',[email])).rowCount).toBe(2);
   expect(await prepareCloud(pgStore(restored),path)).toBe(true);
   expect((await restored.query('SELECT * FROM account_login_grants WHERE email=$1',[email])).rowCount).toBe(0);
   expect((await restored.query('SELECT * FROM accounts WHERE email=$1',[email])).rowCount).toBe(0);
   const recoveredAuth=pgAuthStore(restored);
   for(const token of tokens)expect(await recoveredAuth.redeem(hash(token),{hash:hash('revived-'+token),csrfHash:'c',now:1000,idleMs:100000,absoluteMs:200000,requestHash:'r'})).toBeNull();
   await recoveredAuth.issue({hash:hash('explicit-new-link'),email,accountId:null,expiresAt:1000000,requestHash:'r'},1000);
   expect(await recoveredAuth.accountByEmail(email)).toBeNull();
   const replacement=(await recoveredAuth.redeem(hash('explicit-new-link'),{hash:hash('new-session'),csrfHash:'c',now:1000,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
   expect(replacement.accountId).not.toBe(account.accountId);expect(replacement.isAdmin).toBe(false);
  }finally{await restored?.end();}
 },60000);

 it.runIf(!!process.env.RESTORE_PG_CONTAINER)('restores actual pg_dump bytes into a fresh database, then production replay purges old credentials and every cloud copy',async()=>{
  const f=await fresh();const container=process.env.RESTORE_PG_CONTAINER!;const source=new URL(process.env.DATABASE_URL!);const sourceDb=decodeURIComponent(source.pathname.slice(1));const user=decodeURIComponent(source.username);
  // #1512: economy, match and ending rows in every table with an account column, so the dump holds a row of the account in
  // each of them and the guard sees replay remove it. The pending row exists only during a deletion.
  const id=f.proof.accountId;const bystander=(await pool.query<{id:string}>("SELECT id FROM accounts WHERE email='q@example.com'")).rows[0]!.id;
  await seedEconomyRows(pool,id,bystander,'restore');
  await pool.query("INSERT INTO account_redeemed_grants(token_hash,request_hash,account_id,session_hash,expires_at) VALUES('restore-redeemed','r',$1,$2,1000000)",[id,hash('session-one')]);
  const pendingOnly=['table pending_account_deletions holds no row of the account before deletion'];expect(await unseededTables(pool,id)).toEqual(pendingOnly);
  const snapshot=execFileSync('docker',['exec',container,'pg_dump','-U',user,'-d',sourceDb,'--no-owner','--no-privileges'],{encoding:'utf8',maxBuffer:16*1024*1024});
  expect(snapshot).toContain(f.proof.accountId);expect((await f.remove()).statusCode).toBe(204);await assertPurged(pool,f.proof.accountId);expect(await leftoverRows(pool,id)).toEqual([]);
  const database='wobble_restore_'+randomBytes(6).toString('hex')+'_w2';await pool.query(`CREATE DATABASE ${database}`);databases.push(database);let restored:pg.Pool|undefined;
  try{
   execFileSync('docker',['exec','-i',container,'psql','-U',user,'-d',database,'-v','ON_ERROR_STOP=1'],{input:snapshot,encoding:'utf8',maxBuffer:16*1024*1024});
   const url=new URL(source);url.pathname='/'+database;restored=createPool(url.toString());
   expect((await restored.query('SELECT id FROM accounts WHERE id=$1',[f.proof.accountId])).rowCount).toBe(1);expect((await restored.query('SELECT * FROM account_deletion_grants')).rowCount).toBeGreaterThan(0);
   expect(await unseededTables(restored,id)).toEqual(pendingOnly);
   const recoveredStore=pgStore(restored);expect(await prepareCloud(recoveredStore,join(f.dir,'missing-latest-journal'))).toBe(false);
   expect(await prepareCloud(recoveredStore,f.path)).toBe(true);await assertPurged(restored,f.proof.accountId);
   expect(await leftoverRows(restored,id)).toEqual([]);
   expect((await restored.query("SELECT count(*)::int AS n FROM ledger_entries WHERE profile_id='restore-pb'")).rows[0].n,'bystander ledger entry after replay').toBe(1);
   const app=await f.makeApp(restored);
   for(const token of ['device-one','device-two'])expect((await app.inject({url:'/v4/sync',headers:{authorization:'Bearer '+token}})).statusCode).toBe(410);
   expect((await app.inject({url:'/account',headers:{cookie:f.headers.cookie}})).statusCode).toBe(401);
   for(const token of ['precreation-unused','bound-unused','legacy-null-unused'])expect((await app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1'},payload:{token}})).statusCode).toBe(401);
   expect((await recoveredStore.since((await recoveredStore.deviceBySecretHash(hash('unrelated')))!,0,500)).docs).toEqual(collection(9));
   expect((await readDeletionJournal(f.path))).toHaveLength(1);await app.close();apps.splice(apps.indexOf(app),1);
  }finally{await restored?.end();}
 },60000);
});
