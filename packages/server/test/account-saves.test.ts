import { memoryWorld } from '../src/memory-world';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testApp } from './test-app';
import { loadAuthPolicy } from '../src/auth-config';
import { newProfileStats, normalizeCollection } from '@wobble/shared';
import { DEFAULT_ACCOUNT_SAVE_LIMITS, type AccountSaveLimits } from '../src/account-save-store';
import { collection } from './account-saves-contract';
const origin='https://wobble-beach.gg';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
async function fixture(accountLimits:Partial<AccountSaveLimits>={}) {
 const {store,auth}=memoryWorld();let token='';const app=await testApp({store,accountLimits:{...DEFAULT_ACCOUNT_SAVE_LIMITS,...accountLimits},auth:{store:auth,policy:loadAuthPolicy({}),mailer:{async sendSignOutCode(){},async sendLogin(_email,link){token=link.split('=')[1]!.split('&')[0]!;}}}});
 const requested=await app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'p@example.com'}});
 const login=await app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie:String(requested.headers['set-cookie']).split(';')[0]},payload:{token}});
 const device=await store.createDevice(hash('device'));
 const headers={origin,cookie:String(login.headers['set-cookie']).split(';')[0],'x-csrf-token':login.json().csrfToken,authorization:'Bearer device'};
 return {app,store,auth,device,headers,accountId:login.json().accountId};
}
describe('223 atomic account collections',()=>{
 it('requires explicit adoption before replacing guest data and refuses stale account revisions',async()=>{
  const f=await fixture();await f.store.upsert(f.device,[{key:'streak:1',body:{cur:2,best:3},updatedAt:10}]);
  const response=await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:[{key:'streak:1',body:{cur:4,best:5},updatedAt:0}],accountRevision:7,deviceRevision:0,choice:'local'}});
  expect(response.statusCode).toBe(409);await f.app.close();
 });
});

describe('936 one online save per account',()=>{
 it('has no snapshot or restore routes and refuses the removed device choice',async()=>{
  const f=await fixture();
  expect((await f.app.inject({url:'/v3/account/saves/snapshots',headers:f.headers})).statusCode).toBe(404);
  expect((await f.app.inject({method:'POST',url:'/v3/account/saves/restore',headers:f.headers,payload:{snapshotId:'x',revision:0,local:collection(1)}})).statusCode).toBe(404);
  expect((await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:collection(1),accountRevision:0,deviceRevision:0,choice:'device'}})).statusCode).toBe(400);
  await f.app.close();
 });
});

describe('817 account save poll route',()=>{
 it('answers unchanged without collections, the full read on a difference and 400 on a bad query',async()=>{
  const f=await fixture();await f.store.upsert(f.device,collection(1));
  const url='/v3/account/saves/poll';
  expect((await f.app.inject({url:`${url}?account=none&device=1&linked=0`,headers:{authorization:'Bearer device'}})).statusCode).toBe(401);
  const same=await f.app.inject({url:`${url}?account=none&device=1&linked=0`,headers:f.headers});
  expect(same.statusCode).toBe(200);expect(same.json()).toEqual({unchanged:true});expect(same.headers['cache-control']).toBe('no-store');
  const full=await f.app.inject({url:`${url}?account=none&device=0&linked=0`,headers:f.headers});
  expect(full.json()).toEqual({account:null,device:{collection:collection(1),revision:1,linked:false},economy:'shadow'});
  for(const query of ['','?account=1&device=1','?account=x&device=1&linked=0','?account=none&device=-1&linked=0','?account=none&device=1&linked=2'])
   expect((await f.app.inject({url:`${url}${query}`,headers:f.headers})).statusCode,query).toBe(400);
  await f.app.close();
 });
});

describe('223 account save routes',()=>{
 it('requires both credentials, exposes candidates without mutation and uses typed linked guest denial',async()=>{
  const f=await fixture();
  expect((await f.app.inject({url:'/v3/account/saves',headers:{authorization:'Bearer device'}})).statusCode).toBe(401);
  expect((await f.app.inject({url:'/v3/account/saves',headers:{cookie:f.headers.cookie}})).statusCode).toBe(401);
  await f.store.upsert(f.device,[{...collection(1)[0]!,updatedAt:123}]);
  const before=await f.app.inject({url:'/v3/account/saves',headers:f.headers});expect(before.json()).toEqual({account:null,device:{collection:collection(1),revision:1,linked:false},economy:'shadow'});
  const selected=await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'}});expect(selected.statusCode).toBe(200);expect(selected.json()).toEqual({collection:collection(2),revision:1,economy:'shadow'});
  for(const method of ['GET','POST'] as const){const result=await f.app.inject({method,url:'/v3/sync',headers:{authorization:'Bearer device'},...(method==='POST'?{payload:{docs:collection(3)}}:{})});expect(result.statusCode).toBe(409);expect(result.json()).toEqual({error:'account-linked'});}
  await f.app.close();
 });
 it('applies revision CAS to writes and protects every authenticated mutation from CSRF',async()=>{
  const f=await fixture();await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'}});
  for(const [method,url,payload] of [['PUT','/v3/account/saves',{collection:collection(2),revision:1}],['POST','/v3/account/saves/select',{local:collection(2),accountRevision:1,deviceRevision:0,choice:'local'}]] as const){
   expect((await f.app.inject({method,url,payload,headers:{...f.headers,'x-csrf-token':''}})).statusCode).toBe(403);
   expect((await f.app.inject({method,url,payload,headers:{...f.headers,origin:'https://evil.example'}})).statusCode).toBe(403);
  }
  expect((await f.app.inject({method:'PUT',url:'/v3/account/saves',headers:f.headers,payload:{collection:collection(2),revision:1}})).statusCode).toBe(200);
  expect((await f.app.inject({method:'PUT',url:'/v3/account/saves',headers:f.headers,payload:{collection:collection(3),revision:1}})).statusCode).toBe(409);
  await f.app.close();
 });
 it('normalizes projected identities, whole statistics and tombstones; rejects duplicates without partial writes',async()=>{
  const f=await fixture();const local=[{key:'stats:p',body:{games:4},updatedAt:999},{key:'profile:p',body:{id:'p',name:'Player',ball:'ball:logo',ballEquipmentVersion:2,device:'tilt',settings:{private:true}},updatedAt:2},{key:'streak:1',body:null,updatedAt:10}];
  const invalid=await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:[...local,local[0]],accountRevision:0,deviceRevision:0,choice:'local'}});expect(invalid.statusCode).toBe(400);expect((await f.store.accounts.read({accountId:f.accountId,sessionHash:hash(f.headers.cookie!.split('=')[1]!),now:Date.now},f.device)).account).toBeNull();
  const chosen=await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local,accountRevision:0,deviceRevision:0,choice:'local'}});expect(chosen.statusCode).toBe(200);expect(chosen.json().collection).toEqual(normalizeCollection(local));
  const stored=JSON.stringify((await f.app.inject({url:'/v3/account/saves',headers:f.headers})).json().account);expect(stored).not.toContain('tilt');expect(stored).not.toContain('private');await f.app.close();
 });
 it('permits a full collection larger than guest request bodies and bounds the account quota atomically',async()=>{
  const f=await fixture();const local=normalizeCollection(Array.from({length:400},(_,i)=>({key:`profile:p${i}`,body:{id:`p${i}`,name:`Player${i}`},updatedAt:0})))!;expect(Buffer.byteLength(JSON.stringify(local))).toBeGreaterThan(65536);
  expect((await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local,accountRevision:0,deviceRevision:0,choice:'local'}})).statusCode).toBe(200);await f.app.close();
  const g=await fixture({maxBytes:10});await g.store.upsert(g.device,collection(1));expect((await g.app.inject({method:'POST',url:'/v3/account/saves/select',headers:g.headers,payload:{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'}})).statusCode).toBe(507);
  expect((await g.app.inject({url:'/v3/account/saves',headers:g.headers})).json().device.linked).toBe(false);expect((await g.store.since(g.device,0,500)).docs).toEqual(collection(1));await g.app.close();
 });
});

it('223 account routes refuse a different account cookie with an already-bound device, without leaking owner IDs',async()=>{
 const f=await fixture();await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'}});
 await f.auth.issue({hash:hash('other-link'),email:'other@example.com',accountId:null,expiresAt:Date.now()+10000,requestHash:hash('other-browser')},Date.now());
 const login=await f.app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie:'__Secure-wobble_login=other-browser'},payload:{token:'other-link'}});
 const other={...f.headers,cookie:String(login.headers['set-cookie']).split(';')[0],'x-csrf-token':login.json().csrfToken};
 {const response=await f.app.inject({url:'/v3/account/saves',headers:other});expect(response.statusCode).toBe(409);expect(response.json()).toEqual({error:'account-linked'});expect(response.body).not.toContain(f.accountId);}
 await f.app.close();
});

describe('account save growth limits',()=>{
 const stats=(o:object)=>[{key:'stats:p1',body:{...newProfileStats(),...o},updatedAt:0}];
 const put=(f:Awaited<ReturnType<typeof fixture>>,collection:unknown,revision:number)=>f.app.inject({method:'PUT',url:'/v3/account/saves',headers:f.headers,payload:{collection,revision}});
 const select=(f:Awaited<ReturnType<typeof fixture>>,local:unknown)=>f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local,accountRevision:0,deviceRevision:0,choice:'local'}});
 it('caps the first write absolutely',async()=>{
  const f=await fixture();
  const res=await select(f,stats({gold:3_000_000,goldEarned:3_000_000}));
  expect(res.statusCode).toBe(400);expect(res.json()).toEqual({error:'implausible'});
  expect((await select(f,stats({gold:150_000,goldEarned:150_000,xp:100_000}))).statusCode).toBe(200);
  await f.app.close();
 });
 it('adopts an honest guest save through select without a growth refusal, even over a lower account save',async()=>{
  const f=await fixture();
  expect((await select(f,stats({gold:100,goldEarned:100,xp:100}))).statusCode).toBe(200);
  await f.store.createDevice(hash('guest-two'));const headers={...f.headers,authorization:'Bearer guest-two'};
  const again=await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers,payload:{local:stats({gold:150_000,goldEarned:150_000,xp:1_200_000}),accountRevision:1,deviceRevision:0,choice:'local'}});
  expect(again.statusCode).toBe(200);
  expect((await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:stats({gold:5,goldEarned:1}),accountRevision:2,deviceRevision:0,choice:'local'}})).statusCode).toBe(400); // gold above lifetime earnings is refused
  await f.app.close();
 });
 it('limits growth between writes by server time, not by anything the client sends',async()=>{
  const f=await fixture();
  expect((await select(f,stats({gold:100,goldEarned:100,xp:100}))).statusCode).toBe(200);
  const jump=await put(f,stats({gold:100,goldEarned:100,xp:1_000_000}),1);
  expect(jump.statusCode).toBe(400);expect(jump.json()).toEqual({error:'implausible'});
  expect((await put(f,stats({gold:40_100,goldEarned:40_100,xp:40_100}),1)).statusCode).toBe(200);
  expect((await put(f,stats({gold:90_000,goldEarned:40_100,xp:40_100}),2)).statusCode).toBe(400); // gold without earnings
  const small=async(xp:number,rev:number)=>(await put(f,stats({gold:40_100,goldEarned:40_100,xp}),rev)).statusCode;
  expect([await small(45_000,2),await small(50_000,3),await small(95_000,4)]).toEqual([200,200,400]); // the baseline stays fixed inside the day: 100 + 50k at most
  await f.app.close();
 });
});
describe('2475 account save bodies refuse unknown top-level keys',()=>{
 it.each(['/v4','/v3'])('refuses an extra key on select and write under %s and still takes a released client\'s localBackups',async prefix=>{
  const f=await fixture();
  const select=(payload:object)=>f.app.inject({method:'POST',url:`${prefix}/account/saves/select`,headers:f.headers,payload});
  const write=(payload:object)=>f.app.inject({method:'PUT',url:`${prefix}/account/saves`,headers:f.headers,payload});
  const base={local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'};
  const bad=await select({...base,extra:1});expect(bad.statusCode).toBe(400);expect(bad.json()).toEqual({error:'collection'});
  // v0.13.0 sends localBackups; the server accepts and ignores it.
  const ok=await select({...base,localBackups:[collection(2)]});expect(ok.statusCode).toBe(200);
  const revision=ok.json().revision as number;
  const badWrite=await write({collection:collection(2),revision,extra:1});expect(badWrite.statusCode).toBe(400);expect(badWrite.json()).toEqual({error:'collection'});
  expect((await write({collection:collection(2),revision})).statusCode).toBe(200);
  await f.app.close();
 });
});
