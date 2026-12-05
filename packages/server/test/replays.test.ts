import { createHash, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import { DEFAULT_LIMITS, type Limits } from '../src/config';
const origin='https://wobble-beach.gg';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const closers:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closers.splice(0))await close();});
async function fixture(limits?:Partial<Limits>){
 let now=1000;let token='';const store=memoryStore(()=>now);const auth=memoryAuthStore();
 const app=await buildApp({store,...(limits?{limits:{...DEFAULT_LIMITS,...limits}}:{}),hashSecret:hash,newSecret:()=>randomBytes(32).toString('hex'),now:()=>now,auth:{store:auth,policy:loadAuthPolicy({AUTH_SESSION_PER_SESSION:'1000',AUTH_SESSION_PER_IP:'1000'}),mailer:{async sendLogin(_email,link){token=link.split('=')[1]!.split('&')[0]!;}}}});
 closers.push(()=>app.close());
 const requested=await app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'replay@example.com'}});
 const login=await app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie:String(requested.headers['set-cookie']).split(';')[0]},payload:{token}});
 await store.createDevice(hash('device'));
 const headers={origin,cookie:String(login.headers['set-cookie']).split(';')[0],'x-csrf-token':login.json().csrfToken,authorization:'Bearer device'};
 return {app,store,auth,headers,advance:(ms:number)=>{now+=ms;}};
}
const summary={mode:'bot',names:['A','B'],score:[2,0]};
const doc={rules:{mode:'bot'},names:['A','B'],score:[2,0],arbitrary:'the server stores this without format validation'};
describe('378 replay routes',()=>{
 it.each([['PUT','/account/replays/id'],['POST','/replays/share']] as const)('%s %s rejects a missing body with 400 (#2007)',async(method,url)=>{
  const f=await fixture();
  const response=await f.app.inject({method,url,headers:f.headers});
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({error:'invalid-body'});
 });
 it.each([['PUT','/account/replays/id'],['POST','/replays/share']] as const)('%s %s rejects non-object bodies without storing or charging share bytes (#2007)',async(method,url)=>{
  const f=await fixture({shareBytesPerDayPerIp:Buffer.byteLength(JSON.stringify(doc))});
  for(const body of [null,[],true,42,'replay']){
   const response=await f.app.inject({method,url,headers:{...f.headers,'content-type':'application/json'},payload:JSON.stringify(body)});
   expect(response.statusCode,JSON.stringify(body)).toBe(400);
   expect(response.json()).toEqual({error:'invalid-body'});
  }
  expect((await f.app.inject({url:'/account/replays',headers:f.headers})).json().replays).toEqual([]);
  expect((await f.app.inject({method,url,headers:f.headers,payload:doc})).statusCode).toBe(method==='PUT'?204:200);
 });
 it('requires both session and device; mutations require CSRF and the allowed origin',async()=>{
  const f=await fixture();
  expect((await f.app.inject({url:'/account/replays',headers:f.headers})).statusCode).toBe(200);
  for(const headers of [{authorization:'Bearer device'},{cookie:f.headers.cookie},{...f.headers,authorization:'Bearer invalid'}]){
   expect((await f.app.inject({url:'/account/replays',headers})).statusCode).toBe(401);
  }
  for(const [method,url] of [['PUT','/account/replays/id'],['DELETE','/account/replays/id']] as const){
   for(const headers of [{...f.headers,'x-csrf-token':''},{...f.headers,origin:'https://evil.example'}])expect((await f.app.inject({method,url,headers,...(method==='PUT'?{payload:doc}:{})})).statusCode).toBe(403);
  }
  expect((await f.app.inject({method:'POST',url:'/replays/share',payload:doc})).statusCode).toBe(401);
 });
 it('rejects non-UUID share ids and unsafe account ids before the store',async()=>{
  const f=await fixture();
  for(const id of ['x','not-a-uuid','%00','a%00b','00000000-0000-0000-0000-00000000000g'])expect((await f.app.inject({url:`/replays/${id}`})).statusCode,id).toBe(404);
  const ok=await f.app.inject({method:'POST',url:'/replays/share',headers:f.headers,payload:doc});
  expect((await f.app.inject({url:`/replays/${ok.json().shareId}`})).statusCode).toBe(200);
  for(const id of ['a%00b','a.b','a%20b','x'.repeat(65)])for(const method of ['GET','PUT','DELETE'] as const){
   const res=await f.app.inject({method,url:`/account/replays/${id}`,headers:f.headers,...(method==='PUT'?{payload:doc}:{})});
   expect(res.statusCode,`${method} ${id}`).toBe(400);expect(res.json()).toEqual({error:'invalid-id'});
  }
  expect((await f.app.inject({method:'PUT',url:'/account/replays/k3j9x0ab',headers:f.headers,payload:doc})).statusCode).toBe(204);
 });
 it('keeps the latest 20 after 21 puts, preserves creation time on overwrite and scopes deletion',async()=>{
  const f=await fixture();
  for(let i=0;i<21;i++){f.advance(1);expect((await f.app.inject({method:'PUT',url:`/account/replays/r${i}`,headers:f.headers,payload:doc})).statusCode).toBe(204);}
  const list=(await f.app.inject({url:'/account/replays',headers:f.headers})).json().replays;
  expect(list).toHaveLength(20);expect(list[0]).toEqual({id:'r20',createdAt:1021,summary});expect(list.some((r:{id:string})=>r.id==='r0')).toBe(false);
  f.advance(10);expect((await f.app.inject({method:'PUT',url:'/account/replays/r1',headers:f.headers,payload:{names:['C','D']}})).statusCode).toBe(204);
  const updated=(await f.app.inject({url:'/account/replays',headers:f.headers})).json().replays;
  expect(updated.at(-1)).toEqual({id:'r1',createdAt:1002,summary:{names:['C','D']}});
  expect((await f.app.inject({method:'DELETE',url:'/account/replays/r20',headers:f.headers})).statusCode).toBe(204);
  expect((await f.app.inject({url:'/account/replays',headers:f.headers})).json().replays).toHaveLength(19);
 });
 it('accepts exactly 524288 bytes and refuses 524289 bytes for put and share, including multibyte text',async()=>{
  const f=await fixture();
  const exact=JSON.stringify({text:'ü'.repeat(262138)+'x'});expect(Buffer.byteLength(exact)).toBe(524288);
  for(const [method,url] of [['PUT','/account/replays/large'],['POST','/replays/share']] as const){
   const headers={...f.headers,'content-type':'application/json'};
   expect((await f.app.inject({method,url,headers,payload:exact})).statusCode).toBe(method==='PUT'?204:200);
   const tooBig=exact.replace('x','xx');expect(Buffer.byteLength(tooBig)).toBe(524289);
   expect((await f.app.inject({method,url,headers,payload:tooBig})).statusCode).toBe(413);
  }
 });
 it('allows 10 shares per device per hour, rejects the 11th, and resets after an hour',async()=>{
  const realNow=Date.now();const clock=vi.spyOn(Date,'now').mockImplementation(()=>realNow);closers.push(async()=>{clock.mockRestore();});
  const f=await fixture();const headers={authorization:'Bearer device'};
  for(let i=0;i<10;i++)expect((await f.app.inject({method:'POST',url:'/replays/share',headers,payload:doc})).statusCode).toBe(200);
  expect((await f.app.inject({method:'POST',url:'/replays/share',headers,payload:doc})).statusCode).toBe(429);
  await f.store.createDevice(hash('second'));expect((await f.app.inject({method:'POST',url:'/replays/share',headers:{authorization:'Bearer second'},payload:doc})).statusCode).toBe(200);
  clock.mockImplementation(()=>realNow+3600000);f.advance(3600000);expect((await f.app.inject({method:'POST',url:'/replays/share',headers,payload:doc})).statusCode).toBe(200);
 });
 it('refuses a share beyond the per-address daily bytes with 429 and resets after 24 hours',async()=>{
  const size=Buffer.byteLength(JSON.stringify(doc));const f=await fixture({shareBytesPerDayPerIp:2*size});const headers={authorization:'Bearer device'};
  for(let i=0;i<2;i++)expect((await f.app.inject({method:'POST',url:'/replays/share',headers,payload:doc})).statusCode).toBe(200);
  const refused=await f.app.inject({method:'POST',url:'/replays/share',headers,payload:doc});expect(refused.statusCode).toBe(429);expect(refused.json()).toEqual({error:'share-quota'});
  f.advance(86400000);expect((await f.app.inject({method:'POST',url:'/replays/share',headers,payload:doc})).statusCode).toBe(200);
 });
 it('refuses a share with 507 once the stored shares reach the total ceiling, and accepts again after the purge',async()=>{
  const size=Buffer.byteLength(JSON.stringify(doc));const f=await fixture({maxSharedBytes:2*size});const headers={authorization:'Bearer device'};
  for(let i=0;i<2;i++)expect((await f.app.inject({method:'POST',url:'/replays/share',headers,payload:doc})).statusCode).toBe(200);
  const full=await f.app.inject({method:'POST',url:'/replays/share',headers,payload:doc});expect(full.statusCode).toBe(507);expect(full.json()).toEqual({error:'quota'});
  f.advance(30*86400000);await f.store.replays.purgeExpired(1000+30*86400000);
  expect((await f.app.inject({method:'POST',url:'/replays/share',headers,payload:doc})).statusCode).toBe(200);
 });
 it('returns the unchanged doc publicly until 30 days and returns 404 at expiry',async()=>{
  const f=await fixture();const shared=await f.app.inject({method:'POST',url:'/replays/share',headers:{authorization:'Bearer device'},payload:doc});expect(shared.statusCode).toBe(200);
  const url=`/replays/${shared.json().shareId}`;
  f.advance(30*86400000-1);const read=await f.app.inject({url});expect(read.statusCode).toBe(200);expect(read.json()).toEqual(doc);expect(read.headers['cache-control']).toBe('no-store');
  f.advance(1);expect((await f.app.inject({url})).statusCode).toBe(404);
  expect((await f.app.inject({url:'/replays/unknown'})).statusCode).toBe(404);
 });
});

it('reads an account replay body only for its owner with session and device auth (#382)',async()=>{
 const f=await fixture();
 await f.app.inject({method:'PUT',url:'/account/replays/owned',headers:f.headers,payload:doc});
 const read=await f.app.inject({url:'/account/replays/owned',headers:f.headers});
 expect(read.statusCode).toBe(200);expect(read.json()).toEqual(doc);
 expect(read.headers['cache-control']).toBe('no-store');
 expect((await f.app.inject({url:'/account/replays/unknown',headers:f.headers})).statusCode).toBe(404);
 for(const headers of [{authorization:'Bearer device'},{cookie:f.headers.cookie},{...f.headers,authorization:'Bearer invalid'}]){
  expect((await f.app.inject({url:'/account/replays/owned',headers})).statusCode).toBe(401);
 }
 let token='';
 const otherApp=await buildApp({store:f.store,hashSecret:hash,newSecret:()=>randomBytes(32).toString('hex'),now:()=>1000,auth:{store:f.auth,policy:loadAuthPolicy({}),mailer:{async sendLogin(_email,link){token=link.split('=')[1]!.split('&')[0]!;}}}});
 closers.push(()=>otherApp.close());
 const requested=await otherApp.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'other@example.com'}});
 const login=await otherApp.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie:String(requested.headers['set-cookie']).split(';')[0]},payload:{token}});
 const headers={...f.headers,cookie:String(login.headers['set-cookie']).split(';')[0]};
 expect((await otherApp.inject({url:'/account/replays/owned',headers})).statusCode).toBe(404);
});
