import { memoryWorld } from '../src/memory-world';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { buildApp, type AppDeps } from '../src/app';
import { testApp } from './test-app';
import { memoryStore } from '../src/memory-store';
import { loadAuthPolicy } from '../src/auth-config';
import { initializeDeletionJournal, readDeletionJournal } from '../src/deletion-journal';
import { prepareCloud } from '../src/cloud-startup';
import type { AccountDeletionDeps } from '../src/routes/account-deletion';
import { collection } from './account-saves-contract';
const origin='https://wobble-beach.gg';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
async function fixture(options:Partial<AccountDeletionDeps>={}){
 const dir=await mkdtemp(join(tmpdir(),'wobble-delete-w2-'));const path=join(dir,'journal');await initializeDeletionJournal(path);let now=1000;
 const links:{email:string;link:string;purpose?:string;lang?:string}[]=[];const { store, auth } = memoryWorld();
 const deps:AppDeps={store,hashSecret:hash,newSecret:()=>randomBytes(32).toString('hex'),deletion:{journalPath:path,retryDelaysMs:[],...options},now:()=>now,auth:{store:auth,policy:loadAuthPolicy({AUTH_REQUESTS_PER_ADDRESS:'20',AUTH_REQUESTS_PER_IP:'100',AUTH_CONFIRM_PER_IP:'100',AUTH_SESSION_PER_SESSION:'1000',AUTH_SESSION_PER_IP:'1000'}),mailer:{async sendSignOutCode(){},async sendLogin(email,link,purpose,_code,lang){links.push({email,link,purpose,lang});}}}};
 const app=await testApp(deps);
 let requested=''; // this browser's login-request cookie
 const request=async(email='p@example.com')=>{const r=await app.inject({method:'POST',url:'/account/login',headers:{origin,...(requested?{cookie:requested}:{})},payload:{email}});if(r.headers['set-cookie'])requested=String(r.headers['set-cookie']).split(';')[0]!;return r;};
 const confirm=async(token:string,cookie?:string,bind=requested)=>app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie:[bind,cookie].filter(Boolean).join('; ')},payload:{token}});
 const login=async(email='p@example.com')=>{await request(email);const r=await confirm(links.at(-1)!.link.split('=')[1]!.split('&')[0]!);return {cookie:String(r.headers['set-cookie']).split(';')[0],csrf:r.json().csrfToken,accountId:r.json().accountId};};
 const a=await login();const headers={origin,cookie:a.cookie,'x-csrf-token':a.csrf,authorization:'Bearer device-one'};
 const device=await store.createDevice(hash('device-one'));
 const link=async(h=headers,payload:object={})=>{const r=await app.inject({method:'POST',url:'/account/delete-link',headers:h,payload});return {response:r,token:links.at(-1)!.link.split('=')[1]!.split('&')[0]};};
 const remove=async(token:string,h=headers)=>app.inject({method:'POST',url:'/account/delete',headers:h,payload:{token,confirm:true}});
 const close=async()=>{await app.close();await rm(dir,{recursive:true,force:true});};
 return {app,deps,store,auth,links,device,headers,path,dir,a,request,confirm,login,link,remove,close,advance:(n:number)=>{now+=n;}};
}
describe('223 deletion revokes all cloud copies',()=>{
 it('leaves no redeemable deletion grant when the mail budget refuses the request',async()=>{
  const f=await fixture();try{
   // The login already consumed this address's first mail slot.
   f.deps.auth!.policy.requestsPerAddress=1;
   f.deps.newSecret=()=>'refused-deletion-token';
   const before=f.links.length;
   expect((await f.link()).response.statusCode).toBe(429);
   expect(f.links).toHaveLength(before);
   expect((await f.remove('refused-deletion-token')).statusCode).toBe(400);
   expect(await f.auth.accountByEmail('p@example.com')).not.toBeNull();
  }finally{await f.close();}
 });
 it('requires a fresh emailed deletion link and explicit POST; a scanner GET never consumes or deletes',async()=>{
  const f=await fixture();try{
   const d=await f.link();expect(d.response.statusCode).toBe(202);expect(d.response.json()).toEqual({status:'sent'});expect(f.links.at(-1)?.purpose).toBe('delete');expect(f.links.at(-1)?.email).toBe('p@example.com');expect(f.links.at(-1)?.link).toContain('/#account-delete-token=');
   expect((await f.app.inject({url:'/account/delete?token='+d.token,headers:f.headers})).statusCode).toBe(404);
   expect((await f.app.inject({method:'POST',url:'/account/delete',headers:f.headers,payload:{token:d.token,confirm:false}})).statusCode).toBe(400);
   expect((await f.auth.accountByEmail('p@example.com'))?.accountId).toBe(f.a.accountId);
   const deleted=await f.remove(d.token!);expect(deleted.statusCode).toBe(204);expect(deleted.headers['set-cookie']).toContain('Max-Age=0');expect(await f.auth.accountByEmail('p@example.com')).toBeNull();
  }finally{await f.close();}
 });
 it('purges all linked devices, sessions, recovery snapshots and every unused precreation/login/reauth link',async()=>{
  const f=await fixture();try{
   const at=1000+30*60_000;f.advance(30*60_000);
   expect(await f.auth.touch(f.a.accountId,at)).toEqual({lastOnline:at,previousVisit:1000});
   expect((await f.app.inject({method:'PUT',url:'/account/replays/replay',headers:f.headers,payload:{names:['A','B']}})).statusCode).toBe(204);
   const replayCleanup=vi.spyOn(f.store.replays,'deleteAllForAccount');
   const matchCleanup=vi.spyOn(f.store.matches,'deleteAllForAccount');
   const ledgerCleanup=vi.spyOn(f.store.ledger,'deleteAllForAccount');
   await f.store.upsert(f.device,collection(1));await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'}});
   await f.store.createDevice(hash('device-two'));const h2={...f.headers,authorization:'Bearer device-two'};
   await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:h2,payload:{local:collection(3),accountRevision:1,deviceRevision:0,choice:'account'}});
   const other=await f.store.createDevice(hash('unrelated'));await f.store.upsert(other,collection(9));
   await f.request();const unused=f.links.at(-1)!.link.split('=')[1]!.split('&')[0];const extra=await f.link();const d=await f.link();
   expect((await f.remove(d.token!)).statusCode).toBe(204);expect(replayCleanup).toHaveBeenCalledWith(f.a.accountId);expect(matchCleanup).toHaveBeenCalledWith(f.a.accountId);expect(ledgerCleanup).toHaveBeenCalledWith(f.a.accountId);
   for(const authorization of ['Bearer device-one','Bearer device-two'])for(const [method,url,payload]of [['GET','/v3/sync',undefined],['POST','/v3/sync',{docs:collection(4)}],['GET','/v3/account/saves',undefined],['POST','/devices',undefined],['POST','/account/delete',{token:d.token,confirm:true}]] as const){
    const r=await f.app.inject({method,url,headers:{...f.headers,authorization},...(payload?{payload}:{})});expect(r.statusCode).toBe(410);expect(r.json()).toEqual({error:'cloud-deleted'});
   }
   expect((await f.confirm(unused!)).statusCode).toBe(401);expect((await f.confirm(extra.token!)).statusCode).toBe(401);
   expect(await f.auth.accountByEmail('p@example.com')).toBeNull();expect(await f.auth.session(hash(f.a.cookie!.split('=')[1]!),at,10000)).toBeNull();
   expect(await f.auth.touch(f.a.accountId,at)).toBeNull();
   expect((await f.store.since(other,0,500)).docs).toEqual(collection(9));
   const journal=await readDeletionJournal(f.path);expect(journal).toEqual([{accountId:f.a.accountId,deviceHashes:[hash('device-one'),hash('device-two')].sort()}]);expect(JSON.stringify(journal)).not.toContain('example.com');
   // New explicit registration/login gets a new identity and token; old hashes never revive.
   const next=await f.login();expect(next.accountId).not.toBe(f.a.accountId);const newDevice=await f.store.createDevice(hash('explicit-new-device'));expect(newDevice).not.toBe(f.device);
  }finally{await f.close();}
 });
 it('rejects wrong/expired/purpose/session grants and CSRF without deleting anything',async()=>{
  const f=await fixture();try{
   const d=await f.link();expect((await f.confirm(d.token!)).statusCode).toBe(401);
   for(const url of ['/account/delete-link','/account/delete']){
    expect((await f.app.inject({method:'POST',url,headers:{...f.headers,'x-csrf-token':''},payload:{token:d.token,confirm:true}})).statusCode).toBe(403);
    expect((await f.app.inject({method:'POST',url,headers:{...f.headers,origin:'https://evil.example'},payload:{token:d.token,confirm:true}})).statusCode).toBe(403);
   }
   expect((await f.remove('wrong')).statusCode).toBe(400);
   const second=await f.login();const h={...f.headers,cookie:second.cookie,'x-csrf-token':second.csrf};expect((await f.remove(d.token!,h)).statusCode).toBe(400);
   const foreign=await f.login('other@example.com');expect((await f.remove(d.token!,{...f.headers,cookie:foreign.cookie,'x-csrf-token':foreign.csrf})).statusCode).toBe(400);
   f.advance(900000);expect((await f.remove(d.token!)).statusCode).toBe(400);expect(await f.auth.accountByEmail('p@example.com')).not.toBeNull();
  }finally{await f.close();}
 });
 it('invalidates multiple links issued before account creation, including after journal replay',async()=>{
  const f=await fixture();try{
   const r1=await f.request('new@example.com');const bind1=String(r1.headers['set-cookie']).split(';')[0];const first=f.links.at(-1)!.link.split('=')[1]!.split('&')[0];await f.request('new@example.com');const unused=f.links.at(-1)!.link.split('=')[1]!.split('&')[0];
   // Each request re-binds the browser; the first link needs its own binding cookie.
   const login=await f.confirm(first!,undefined,bind1);const h={...f.headers,cookie:String(login.headers['set-cookie']).split(';')[0],'x-csrf-token':login.json().csrfToken};const d=await f.link(h);expect((await f.remove(d.token!,h)).statusCode).toBe(204);
   expect((await f.confirm(unused!)).statusCode).toBe(401);expect(await prepareCloud(f.store,f.path)).toBe(true);expect((await f.confirm(unused!)).statusCode).toBe(401);
  }finally{await f.close();}
 });
 it('fences another live app after fsync/purge failure until startup replay; unrelated guests still work there',async()=>{
  const f=await fixture({beforePurge:async()=>{throw new Error('crash after durable append');}});let replica:Awaited<ReturnType<typeof buildApp>>|undefined;
  try{
   await f.store.upsert(f.device,collection(1));await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'}});
   const other=await f.store.createDevice(hash('unrelated'));await f.store.upsert(other,collection(9));const d=await f.link();expect((await f.remove(d.token!)).statusCode).toBe(503);
   expect((await f.app.inject({method:'POST',url:'/devices'})).statusCode).toBe(503);
   replica=await testApp(f.deps);expect((await replica.inject({url:'/v3/sync',headers:{authorization:'Bearer device-one'}})).statusCode).toBe(503);
   expect((await replica.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'p@example.com'}})).statusCode).toBe(503);
   expect((await replica.inject({url:'/v3/sync',headers:{authorization:'Bearer unrelated'}})).statusCode).toBe(200);
   expect(await prepareCloud(f.store,f.path)).toBe(true);expect((await replica.inject({url:'/v3/sync',headers:{authorization:'Bearer device-one'}})).statusCode).toBe(410);expect(await f.auth.accountByEmail('p@example.com')).toBeNull();
  }finally{await replica?.close();await f.close();}
 });
 it('does not create a missing journal or report success; resumes the authorized fence only after explicit recovery',async()=>{
  const f=await fixture();try{
   const d=await f.link();await rm(f.path);expect((await f.remove(d.token!)).statusCode).toBe(503);await expect(stat(f.path)).rejects.toMatchObject({code:'ENOENT'});expect(await prepareCloud(f.store,f.path)).toBe(false);
   await initializeDeletionJournal(f.path);expect(await prepareCloud(f.store,f.path)).toBe(true);expect(await f.auth.accountByEmail('p@example.com')).toBeNull();
  }finally{await f.close();}
 });
 it('replays idempotently after DB commit but before a successful response',async()=>{
  const f=await fixture({afterCommit:async()=>{throw new Error('lost response');}});try{
   await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'}});
   const d=await f.link();expect((await f.remove(d.token!)).statusCode).toBe(503);expect(await f.auth.accountByEmail('p@example.com')).toBeNull();
   expect(await prepareCloud(f.store,f.path)).toBe(true);expect(await prepareCloud(f.store,f.path)).toBe(true);expect(await readDeletionJournal(f.path)).toHaveLength(1);await expect(f.store.deviceBySecretHash(hash('device-one'))).rejects.toThrow('cloud-deleted');
  }finally{await f.close();}
 });
});
describe('2031 deletion mail language',()=>{
 it.each([['fr','fr'],['da','da'],['es-MX','es'],['sv','en'],[42,'en']])('sends the deletion mail in the language the game showed (%s)',async(lang,expected)=>{
  const f=await fixture();try{
   const {response}=await f.link(f.headers,{lang});
   expect(response.statusCode).toBe(202);
   expect(f.links.at(-1)).toMatchObject({purpose:'delete',lang:expected});
  }finally{await f.close();}
 });
 it('leaves a request without a language to the mailer fallback',async()=>{
  const f=await fixture();try{
   const {response}=await f.link();
   expect(response.statusCode).toBe(202);
   expect(f.links.at(-1)).toMatchObject({purpose:'delete'});
   expect(f.links.at(-1)!.lang).toBeUndefined();
  }finally{await f.close();}
 });
});
describe('2475 deletion bodies refuse unknown top-level keys',()=>{
 it('refuses delete-link with an extra key and sends no mail; a request without a body still gets its link',async()=>{
  const f=await fixture();try{
   const before=f.links.length;
   const r=await f.app.inject({method:'POST',url:'/account/delete-link',headers:f.headers,payload:{lang:'de',extra:1}});
   expect(r.statusCode).toBe(400);expect(r.json()).toEqual({error:'invalid-request'});expect(f.links).toHaveLength(before);
   const bare=await f.app.inject({method:'POST',url:'/account/delete-link',headers:f.headers});
   expect(bare.statusCode).toBe(202);expect(f.links).toHaveLength(before+1);
  }finally{await f.close();}
 });
 it('refuses delete with an extra key and deletes nothing; the same token then deletes',async()=>{
  const f=await fixture();try{
   const {token}=await f.link();
   const r=await f.app.inject({method:'POST',url:'/account/delete',headers:f.headers,payload:{token,confirm:true,extra:1}});
   expect(r.statusCode).toBe(400);expect(r.json()).toEqual({error:'confirmation-required'});
   expect((await f.remove(token!)).statusCode).toBe(204);
  }finally{await f.close();}
 });
});
describe('951 one readiness source for the cloud gate and healthz',()=>{
 it('reports cloud:false on healthz once a deletion lock closes the cloud routes',async()=>{
  const f=await fixture({afterCommit:async()=>{throw new Error('lost response');}});try{
   expect((await f.app.inject({method:'GET',url:'/healthz'})).json()).toMatchObject({cloud:true});
   const d=await f.link();expect((await f.remove(d.token!)).statusCode).toBe(503);
   const health=await f.app.inject({method:'GET',url:'/healthz'});expect(health.statusCode).toBe(200);expect(health.json()).toEqual({status:'ok',database:true,cloud:false});
   expect((await f.app.inject({method:'GET',url:'/account'})).statusCode).toBe(503);
  }finally{await f.close();}
 });
});
describe('851 lock reasons are logged without personal data',()=>{
 it('logs the original error when a deletion fails after the fence commit, then stays locked',async()=>{
  const f=await fixture({beforePurge:async()=>{throw Object.assign(new Error('no space left on device'),{code:'ENOSPC'});}});
  const log=vi.spyOn(console,'error').mockImplementation(()=>undefined);
  try{
   const d=await f.link();expect((await f.remove(d.token!)).statusCode).toBe(503);
   const lines=log.mock.calls.map(c=>c.join(' '));
   expect(lines).toContain('account deletion failed after its fence commit; cloud and accounts are locked: Error [ENOSPC]: no space left on device');
   const all=lines.join('\n');
   for(const secret of ['p@example.com',f.a.accountId,hash('device-one'),d.token])expect(all).not.toContain(secret);
   expect((await f.app.inject({method:'POST',url:'/devices'})).statusCode).toBe(503); // still fail-closed
  }finally{log.mockRestore();await f.close();}
 });
 it('prepareCloud names a missing journal, keeps it missing and stays locked',async()=>{
  const f=await fixture();const lines:string[]=[];
  try{
   await rm(f.path);expect(await prepareCloud(f.store,f.path,l=>lines.push(l))).toBe(false);
   expect(lines).toHaveLength(1);expect(lines[0]).toMatch(/^cloud and accounts locked at start: deletion journal reconcile failed: Error \[ENOENT\]/);
   await expect(stat(f.path)).rejects.toMatchObject({code:'ENOENT'});
  }finally{await f.close();}
 });
 it('prepareCloud names a corrupt journal, leaves the file untouched and stays locked',async()=>{
  const f=await fixture();const lines:string[]=[];
  try{
   await writeFile(f.path,'{"accountId":\n');const before=await readFile(f.path,'utf8');
   expect(await prepareCloud(f.store,f.path,l=>lines.push(l))).toBe(false);
   expect(lines).toHaveLength(1);expect(lines[0]).toContain('deletion journal reconcile failed');
   expect(await readFile(f.path,'utf8')).toBe(before);
  }finally{await f.close();}
 });
 it('prepareCloud says so when no journal path is configured',async()=>{
  const lines:string[]=[];expect(await prepareCloud(memoryStore(),undefined,l=>lines.push(l))).toBe(false);
  expect(lines).toEqual(['cloud and accounts locked at start: DELETION_JOURNAL_PATH is not set']);
 });
});
describe('3154 finish an interrupted deletion automatically',()=>{
 const cloud=async(f:Awaited<ReturnType<typeof fixture>>)=>(await f.app.inject({method:'GET',url:'/healthz'})).json().cloud as boolean;
 const fault=async()=>{throw new Error('connection lost');};
 const quiet=()=>{const error=vi.spyOn(console,'error').mockImplementation(()=>undefined),log=vi.spyOn(console,'log').mockImplementation(()=>undefined);
  return {lines:()=>[...error.mock.calls,...log.mock.calls].map(c=>c.join(' ')),restore:()=>{error.mockRestore();log.mockRestore();}};};
 it('stays locked while the cleanup runs, then deletes the account and opens again after a short fault',async()=>{
  const f=await fixture({beforePurge:fault,retryDelaysMs:[1,1,1]});const out=quiet();
  const real=f.store.deletions.reconcile.bind(f.store.deletions);let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});
  const reconcile=vi.spyOn(f.store.deletions,'reconcile').mockImplementationOnce(fault).mockImplementationOnce(async journal=>{await gate;await real(journal);});
  try{
   await f.app.inject({method:'POST',url:'/v3/account/saves/select',headers:f.headers,payload:{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'}});
   const d=await f.link();expect((await f.remove(d.token!)).statusCode).toBe(503);
   await vi.waitFor(()=>{expect(reconcile).toHaveBeenCalledTimes(2);});
   expect(await cloud(f)).toBe(false);expect((await f.app.inject({method:'POST',url:'/devices'})).statusCode).toBe(503);
   release();await vi.waitFor(async()=>{expect(await cloud(f)).toBe(true);});
   expect(await f.auth.accountByEmail('p@example.com')).toBeNull();expect(await readDeletionJournal(f.path)).toHaveLength(1);
   expect((await f.app.inject({url:'/v3/sync',headers:{authorization:'Bearer device-one'}})).statusCode).toBe(410);
   expect((await f.app.inject({method:'POST',url:'/devices'})).statusCode).toBe(201);
   expect(reconcile).toHaveBeenCalledTimes(2);expect(out.lines()).toContain('account deletion cleanup finished; cloud and accounts are open again');
  }finally{out.restore();await f.close();}
 });
 it('stays locked after a lasting fault and logs it without personal data',async()=>{
  const f=await fixture({beforePurge:fault,retryDelaysMs:[1,1]});const out=quiet();
  const reconcile=vi.spyOn(f.store.deletions,'reconcile').mockImplementation(fault);
  try{
   const d=await f.link();expect((await f.remove(d.token!)).statusCode).toBe(503);
   await vi.waitFor(()=>{expect(out.lines()).toContain('account deletion cleanup failed 2 of 2 times; cloud and accounts stay locked until restart: Error: connection lost');});
   expect(reconcile).toHaveBeenCalledTimes(2);expect(await cloud(f)).toBe(false);expect((await f.app.inject({method:'POST',url:'/devices'})).statusCode).toBe(503);
   for(const secret of ['p@example.com',f.a.accountId,hash('device-one'),d.token])expect(out.lines().join('\n')).not.toContain(secret);
  }finally{out.restore();await f.close();}
 });
 it('never creates a missing journal and stays locked',async()=>{
  const f=await fixture({retryDelaysMs:[1,1]});const out=quiet();
  try{
   const d=await f.link();await rm(f.path);expect((await f.remove(d.token!)).statusCode).toBe(503);
   await vi.waitFor(()=>{expect(out.lines().some(l=>l.includes('stay locked until restart: Error [ENOENT]'))).toBe(true);});
   await expect(stat(f.path)).rejects.toMatchObject({code:'ENOENT'});expect(await cloud(f)).toBe(false);
  }finally{out.restore();await f.close();}
 });
});
describe('3155 a deletion mail that does not go out',()=>{
 it('leaves a log line with the reason and without the address',async()=>{
  const f=await fixture();const log=vi.spyOn(console,'error').mockImplementation(()=>{});try{
   f.deps.auth!.mailer!.sendLogin=async()=>{throw Object.assign(new Error('p@example.com refused'),{code:'ETIMEDOUT',command:'CONN'});};
   const r=await f.app.inject({method:'POST',url:'/account/delete-link',headers:f.headers,payload:{}});
   expect(r.statusCode).toBe(503);
   expect(log.mock.calls).toEqual([['mail send failed (account-deletion): Error [ETIMEDOUT] command=CONN']]);
  }finally{log.mockRestore();await f.close();}
 });
});
