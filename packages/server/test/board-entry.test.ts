import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import { initializeDeletionJournal } from '../src/deletion-journal';
const origin='https://wobble-beach.gg';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const closers:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closers.splice(0))await close();});
async function fixture(){
 const dir=await mkdtemp(join(tmpdir(),'wobble-board-'));const journalPath=join(dir,'journal');await initializeDeletionJournal(journalPath);
 let now=1000;const links:string[]=[];const store=memoryStore(()=>now);const auth=memoryAuthStore();
 const app=await buildApp({store,hashSecret:hash,newSecret:()=>randomBytes(32).toString('hex'),deletion:{journalPath},now:()=>now,auth:{store:auth,policy:loadAuthPolicy({AUTH_REQUESTS_PER_ADDRESS:'20',AUTH_SESSION_PER_SESSION:'1000',AUTH_SESSION_PER_IP:'1000'}),mailer:{async sendLogin(_email,link){links.push(link);}}}});
 closers.push(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
 let bound='';
 const login=async(email:string)=>{
  const requested=await app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email}});bound=String(requested.headers['set-cookie']).split(';')[0]!;
  const token=links.at(-1)!.split('=')[1]!.split('&')[0]!;
  const r=await app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie:bound},payload:{token}});
  return {cookie:String(r.headers['set-cookie']).split(';')[0]!,csrf:r.json().csrfToken as string,accountId:r.json().accountId as string};
 };
 const a=await login('board@example.com');await store.createDevice(hash('device'));
 const headers={origin,cookie:a.cookie,'x-csrf-token':a.csrf,authorization:'Bearer device'};
 const b=await login('other@example.com');await store.createDevice(hash('device-b'));
 const headersB={origin,cookie:b.cookie,'x-csrf-token':b.csrf,authorization:'Bearer device-b'};
 // A second device of account A, to prove that hidden belongs to the account and not to a device.
 await store.createDevice(hash('device-2'));const headers2={...headers,authorization:'Bearer device-2'};
 const put=(body:unknown,h:Record<string,string>=headers)=>app.inject({method:'PUT',url:'/account/board-entry',headers:h,payload:body as object});
 const get=(h:Record<string,string>=headers)=>app.inject({url:'/account/board-entry',headers:h});
 const hide=(hidden:unknown,h:Record<string,string>=headers)=>app.inject({method:'PUT',url:'/account/board-entry/hidden',headers:h,payload:{hidden}});
 return {app,store,auth,a,headers,headers2,headersB,put,get,hide,advance:(n:number)=>{now+=n;},remove:async()=>{
  await app.inject({method:'POST',url:'/account/delete-link',headers,payload:{}});
  const token=links.at(-1)!.split('=')[1]!.split('&')[0]!;
  return app.inject({method:'POST',url:'/account/delete',headers,payload:{token,confirm:true}});
 }};
}
const entry={profileId:'p1',name:'Nina',country:'DE',chosen:false};
const empty={profileId:null,name:null,country:null,chosen:false,hidden:false};
const keysDeep=(v:unknown):string[]=>v&&typeof v==='object'?Object.entries(v).flatMap(([k,x])=>[k,...keysDeep(x)]):[];
describe('1342 board entry routes',()=>{
 it('reads an empty entry, then publishes and reads it back, without e-mail or account id anywhere',async()=>{
  const f=await fixture();
  expect((await f.get()).json()).toEqual(empty);
  const put=await f.put({...entry,email:'board@example.com',accountId:f.a.accountId});
  expect(put.statusCode).toBe(200);expect(put.headers['cache-control']).toBe('no-store');
  const read=await f.get();expect(read.statusCode).toBe(200);
  expect(read.json()).toEqual({...entry,hidden:false});expect(put.json()).toEqual({...entry,hidden:false});
  for(const body of [put.body,read.body]){expect(keysDeep(JSON.parse(body))).not.toContain('email');expect(keysDeep(JSON.parse(body))).not.toContain('accountId');expect(body).not.toContain(f.a.accountId);expect(body).not.toContain('board@example.com');}
 });
 it('keeps globally distinct own tags through equal board names and renames without adding tag to board replies',async()=>{
  const f=await fixture();
  const session=async(headers:Record<string,string>)=>(await f.app.inject({url:'/account',headers})).json();
  const a=await session(f.headers),b=await session(f.headersB);
  expect(a.tag).toEqual(expect.any(Number));expect(b.tag).toEqual(expect.any(Number));expect(a.tag).not.toBe(b.tag);
  for(const headers of [f.headers,f.headersB]){
   expect((await f.put({...entry,name:'Same',tag:1},headers)).statusCode).toBe(200);
   expect(keysDeep((await f.get(headers)).json())).not.toContain('tag');
  }
  expect((await f.put({...entry,name:'Renamed'})).statusCode).toBe(200);
  expect((await session(f.headers)).tag).toBe(a.tag);expect((await session(f.headersB)).tag).toBe(b.tag);
 });
 it('keeps entries per account',async()=>{
  const f=await fixture();await f.put(entry);
  expect((await f.get(f.headersB)).json()).toEqual(empty);
 });
 it('requires both session and device; mutations require CSRF and the allowed origin',async()=>{
  const f=await fixture();
  expect((await f.get()).statusCode).toBe(200);
  for(const headers of [{authorization:'Bearer device'},{cookie:f.headers.cookie},{...f.headers,authorization:'Bearer invalid'}] as Record<string,string>[]){
   expect((await f.get(headers)).statusCode).toBe(401);
  }
  const { authorization: _device, ...noDevice }=f.headers;
  for(const headers of [noDevice as Record<string,string>,{...f.headers,authorization:'Bearer invalid'}])expect((await f.put(entry,headers)).statusCode).toBe(401);
  for(const headers of [{...f.headers,'x-csrf-token':''},{...f.headers,origin:'https://evil.example'}])expect((await f.put(entry,headers)).statusCode).toBe(403);
  expect((await f.put(entry)).statusCode).toBe(200);
 });
 it('leaves no entry behind when the account is deleted',async()=>{
  const f=await fixture();expect((await f.put(entry)).statusCode).toBe(200);
  const cleanup=vi.spyOn(f.store.boardEntries,'deleteAllForAccount');
  expect((await f.remove()).statusCode).toBe(204);expect(cleanup).toHaveBeenCalledWith(f.a.accountId);
 });

 const bad:[string,object][]=[
  ['empty name',{...entry,name:''}],['whitespace name',{...entry,name:'   '}],['19 units',{...entry,name:'a'.repeat(19)}],
  ['bidi override',{...entry,name:'ab\u202Ecd'}],['zero-width space',{...entry,name:'a\u200Bb'}],['NUL',{...entry,name:'a\u0000b'}],['line separator',{...entry,name:'a\u2028b'}],
  ['unknown country',{...entry,country:'ZZ'}],['lowercase country',{...entry,country:'de'}],['bad profile id',{...entry,profileId:'a b'}],
  ['missing chosen',{profileId:'p1',name:'Nina',country:'DE'}],['missing name',{profileId:'p1',country:'DE',chosen:false}],
 ];
 it.each(bad)('refuses %s with 400 and keeps the stored entry',async(_label,body)=>{
  const f=await fixture();await f.put(entry);
  const res=await f.put(body);expect(res.statusCode).toBe(400);expect(res.json()).toEqual({error:'invalid-board-entry'});
  expect((await f.get()).json()).toEqual({...entry,hidden:false});
 });
 it('accepts 18 emoji units and refuses 19, stores a name trimmed and ignores extra keys',async()=>{
  const f=await fixture();
  expect((await f.put({...entry,name:'😀'.repeat(9)})).statusCode).toBe(200);
  expect((await f.put({...entry,name:'😀'.repeat(9)+'a'})).statusCode).toBe(400);
  expect((await f.get()).json().name).toBe('😀'.repeat(9));
  const res=await f.put({...entry,name:'  Nina  ',extra:1});expect(res.statusCode).toBe(200);expect(res.json().name).toBe('Nina');
  expect((await f.put({...entry,name:'👨\u200D👩'})).statusCode).toBe(200);
 });

 it('PUT /account/board-entry/hidden sets only hidden, for every device of the account',async()=>{
  const f=await fixture();
  const first=await f.hide(true);expect(first.statusCode).toBe(200);expect(first.json()).toEqual({...empty,hidden:true});
  expect((await f.put(entry,f.headers2)).json()).toEqual({...entry,hidden:true});
  expect((await f.get(f.headers2)).json()).toEqual({...entry,hidden:true});
  expect((await f.get(f.headersB)).json()).toEqual(empty);
  expect((await f.hide(false,f.headers2)).json()).toEqual({...entry,hidden:false});
 });
 it('a publish body carrying hidden never changes hidden',async()=>{
  const f=await fixture();await f.hide(true);
  expect((await f.put({...entry,hidden:false})).json().hidden).toBe(true);
  expect((await f.get()).json().hidden).toBe(true);
  await f.hide(false);expect((await f.put({...entry,hidden:true})).json().hidden).toBe(false);
 });
 it('refuses a malformed hidden body and requires session, device and CSRF',async()=>{
  const f=await fixture();await f.hide(true);
  for(const hidden of ['yes',1,null,undefined]){const r=await f.hide(hidden);expect(r.statusCode).toBe(400);expect(r.json()).toEqual({error:'invalid-board-entry'});}
  expect((await f.get()).json().hidden).toBe(true);
  expect((await f.hide(false,{...f.headers,'x-csrf-token':''})).statusCode).toBe(403);
  expect((await f.hide(false,{...f.headers,authorization:'Bearer invalid'})).statusCode).toBe(401);
  expect((await f.get()).json().hidden).toBe(true);
 });
});
