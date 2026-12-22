import { memoryWorld } from '../src/memory-world';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testApp } from './test-app';
import { loadAuthPolicy } from '../src/auth-config';
import { initializeDeletionJournal } from '../src/deletion-journal';
import type { MemoryRatings } from '../src/rating';
const origin='https://wobble-beach.gg';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const closers:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closers.splice(0))await close();});
async function fixture(){
 const dir=await mkdtemp(join(tmpdir(),'wobble-board-'));const journalPath=join(dir,'journal');await initializeDeletionJournal(journalPath);
 let now=1000;const links:string[]=[];const { store, auth } = memoryWorld(()=>now);
 const app=await testApp({store,deletion:{journalPath},now:()=>now,auth:{store:auth,policy:loadAuthPolicy({AUTH_REQUESTS_PER_ADDRESS:'20',AUTH_SESSION_PER_SESSION:'1000',AUTH_SESSION_PER_IP:'1000'}),mailer:{async sendSignOutCode(){},async sendLogin(_email,link){links.push(link);}}}});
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
 const show=(visibility:unknown,h:Record<string,string>=headers)=>app.inject({method:'PUT',url:'/account/board-entry/visibility',headers:h,payload:{visibility}});
 return {app,store,auth,a,headers,headers2,headersB,put,get,hide,show,advance:(n:number)=>{now+=n;},remove:async()=>{
  await app.inject({method:'POST',url:'/account/delete-link',headers,payload:{}});
  const token=links.at(-1)!.split('=')[1]!.split('&')[0]!;
  return app.inject({method:'POST',url:'/account/delete',headers,payload:{token,confirm:true}});
 }};
}
const entry={profileId:'p1',name:'Nina',country:'DE',chosen:false};
const empty={profileId:null,name:null,country:null,chosen:false,hidden:false,visibility:'public',countryChangeAt:null,look:null};
/** The entry's own public id (#2365): in every reply that has an entry, never in an empty one. */
const PID=expect.stringMatching(/^[A-Za-z0-9_-]{22}$/);
const pub={hidden:false,visibility:'public'},priv={hidden:true,visibility:'private'};
const keysDeep=(v:unknown):string[]=>v&&typeof v==='object'?Object.entries(v).flatMap(([k,x])=>[k,...keysDeep(x)]):[];
describe('1342 board entry routes',()=>{
 it('reads an empty entry, then publishes and reads it back, without e-mail or account id anywhere',async()=>{
  const f=await fixture();
  expect((await f.get()).json()).toEqual(empty);
  const put=await f.put(entry);
  expect(put.statusCode).toBe(200);expect(put.headers['cache-control']).toBe('no-store');
  const read=await f.get();expect(read.statusCode).toBe(200);
  expect(read.json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...pub});expect(put.json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...pub});
  for(const body of [put.body,read.body]){expect(keysDeep(JSON.parse(body))).not.toContain('email');expect(keysDeep(JSON.parse(body))).not.toContain('accountId');expect(body).not.toContain(f.a.accountId);expect(body).not.toContain('board@example.com');}
 });
 it('keeps globally distinct own tags through equal board names and renames without adding tag to board replies',async()=>{
  const f=await fixture();
  const session=async(headers:Record<string,string>)=>(await f.app.inject({url:'/account',headers})).json();
  const a=await session(f.headers),b=await session(f.headersB);
  expect(a.tag).toEqual(expect.any(Number));expect(b.tag).toEqual(expect.any(Number));expect(a.tag).not.toBe(b.tag);
  for(const headers of [f.headers,f.headersB]){
   expect((await f.put({...entry,name:'Same',tag:1},headers)).statusCode).toBe(400);
   expect((await f.put({...entry,name:'Same'},headers)).statusCode).toBe(200);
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
  expect((await f.get()).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...pub});
 });
 it('2475 refuses an unknown top-level key on every board write with 400 and keeps the stored entry',async()=>{
  const f=await fixture();await f.put(entry);
  for(const body of [{...entry,extra:1},{...entry,email:'board@example.com',accountId:f.a.accountId}]){const r=await f.put(body);expect(r.statusCode).toBe(400);expect(r.json()).toEqual({error:'invalid-board-entry'});}
  const vis=await f.app.inject({method:'PUT',url:'/account/board-entry/visibility',headers:f.headers,payload:{visibility:'private',extra:1}});
  expect(vis.statusCode).toBe(400);expect(vis.json()).toEqual({error:'invalid-board-entry'});
  const hid=await f.app.inject({method:'PUT',url:'/account/board-entry/hidden',headers:f.headers,payload:{hidden:true,extra:1}});
  expect(hid.statusCode).toBe(400);expect(hid.json()).toEqual({error:'invalid-board-entry'});
  expect((await f.get()).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...pub});
 });
 it('accepts 18 emoji units and refuses 19 and stores a name trimmed',async()=>{
  const f=await fixture();
  expect((await f.put({...entry,name:'😀'.repeat(9)})).statusCode).toBe(200);
  expect((await f.put({...entry,name:'😀'.repeat(9)+'a'})).statusCode).toBe(400);
  expect((await f.get()).json().name).toBe('😀'.repeat(9));
  const res=await f.put({...entry,name:'  Nina  '});expect(res.statusCode).toBe(200);expect(res.json().name).toBe('Nina');
  expect((await f.put({...entry,name:'👨\u200D👩'})).statusCode).toBe(200);
 });

 it('PUT /account/board-entry/hidden sets only hidden, for every device of the account',async()=>{
  const f=await fixture();
  const first=await f.hide(true);expect(first.statusCode).toBe(200);expect(first.json()).toEqual({...empty,...priv});
  expect((await f.put(entry,f.headers2)).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...priv});
  expect((await f.get(f.headers2)).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...priv});
  expect((await f.get(f.headersB)).json()).toEqual(empty);
  expect((await f.hide(false,f.headers2)).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...pub});
 });
 it('#2325 T3 PUT /account/board-entry/visibility sets Public or Private for every device of the account',async()=>{
  const f=await fixture();
  const first=await f.show('private');expect(first.statusCode).toBe(200);expect(first.headers['cache-control']).toBe('no-store');expect(first.json()).toEqual({...empty,...priv});
  expect((await f.put(entry,f.headers2)).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...priv});
  expect((await f.get(f.headers2)).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...priv});
  expect((await f.get(f.headersB)).json()).toEqual(empty);
  expect((await f.show('public',f.headers2)).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...pub});
 });
 it('#2325 T3 #2326 refuses a visibility other than public, friends or private and requires session, device and CSRF',async()=>{
  const f=await fixture();await f.show('private');
  for(const v of ['Friends','Public','',true,null,undefined]){const r=await f.show(v);expect(r.statusCode,String(v)).toBe(400);expect(r.json()).toEqual({error:'invalid-board-entry'});}
  expect((await f.show('public',{...f.headers,'x-csrf-token':''})).statusCode).toBe(403);
  expect((await f.show('public',{...f.headers,authorization:'Bearer invalid'})).statusCode).toBe(401);
  expect((await f.get()).json().visibility).toBe('private');
 });
 it('#2325 T3 an old client that still sends hidden sets the visibility and reads hidden back (kept for one release)',async()=>{
  const f=await fixture();await f.put(entry);
  expect((await f.hide(true)).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...priv});
  expect((await f.get()).json()).toEqual({...entry,publicId:PID,look:null,countryChangeAt:null,...priv});
  await f.show('public');expect((await f.get()).json().hidden).toBe(false);
 });
 it('refuses a publish body carrying hidden and never changes hidden',async()=>{
  const f=await fixture();await f.hide(true);
  expect((await f.put({...entry,countryChangeAt:null,...pub})).statusCode).toBe(400);
  expect((await f.get()).json().hidden).toBe(true);
  await f.hide(false);expect((await f.put({...entry,countryChangeAt:null,...priv})).statusCode).toBe(400);
  expect((await f.get()).json().hidden).toBe(false);
 });
 it('refuses a malformed hidden body and requires session, device and CSRF',async()=>{
  const f=await fixture();await f.hide(true);
  for(const hidden of ['yes',1,null,undefined]){const r=await f.hide(hidden);expect(r.statusCode).toBe(400);expect(r.json()).toEqual({error:'invalid-board-entry'});}
  expect((await f.get()).json().hidden).toBe(true);
  expect((await f.hide(false,{...f.headers,'x-csrf-token':''})).statusCode).toBe(403);
  expect((await f.hide(false,{...f.headers,authorization:'Bearer invalid'})).statusCode).toBe(401);
  expect((await f.get()).json().hidden).toBe(true);
 });
 it('1699 AC-12 refuses an early country change with 409 country-locked and the date of the next possible change',async()=>{
  const f=await fixture();const DAY=86_400_000;
  expect((await f.put(entry)).statusCode).toBe(200);
  (f.store.ratings as typeof f.store.ratings&MemoryRatings).seed(f.a.accountId,{rating:1000,games:1},1000);
  const moved=await f.put({...entry,country:'FR'});
  expect(moved.statusCode).toBe(200);expect(moved.json()).toEqual({...entry,publicId:PID,look:null,country:'FR',...pub,countryChangeAt:1000+30*DAY});
  f.advance(DAY);
  const refused=await f.put({...entry,name:'Nora',country:'NL'});
  expect(refused.statusCode).toBe(409);expect(refused.headers['cache-control']).toBe('no-store');
  expect(refused.json()).toEqual({error:'country-locked',countryChangeAt:1000+30*DAY});
  expect((await f.get()).json()).toEqual({...entry,publicId:PID,look:null,country:'FR',...pub,countryChangeAt:1000+30*DAY});
  // A rename inside the window is no country change.
  expect((await f.put({...entry,name:'Nora',country:'FR'})).statusCode).toBe(200);
 });
 it('2325 T2 stores the published look with only owned items, echoes it to the owner and keeps nothing else of it',async()=>{
  const f=await fixture();
  const look={skin:'spiky',parts:['antlers','apron'],color:'Rot',ball:'ball:swirl'};
  const put=await f.put({...entry,look:{...look,extra:'<b>'}});
  expect(put.statusCode).toBe(200);
  // Nothing bought: the head shape and the ball become the free defaults, the parts go; Rot is a free colour.
  const kept={skin:'bumps',parts:[],color:'Rot',ball:'ball:logo'};
  expect(put.json().look).toEqual(kept);
  expect((await f.get()).json().look).toEqual(kept);
  expect(put.body).not.toContain('extra');
  // A publish without a look (a client from before T2) stores none.
  expect((await f.put(entry)).json().look).toBeNull();
 });
 it('2325 T2 refuses a malformed look with 400 and keeps the stored entry',async()=>{
  const f=await fixture();
  const look={skin:'bumps',parts:[],color:'Rot',ball:'ball:logo'};
  await f.put({...entry,look});
  for(const bad of [{...look,parts:Array.from({length:17},(_,i)=>`cap${i}`)},{...look,color:'"><b>'},{...look,parts:'antlers'},{...look,ball:undefined},null]){
   const r=await f.put({...entry,name:'Nora',look:bad});expect(r.statusCode,JSON.stringify(bad)).toBe(400);
  }
  expect((await f.get()).json()).toMatchObject({name:'Nina',look});
 });
});
