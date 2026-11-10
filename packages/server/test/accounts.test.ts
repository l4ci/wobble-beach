import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import { AuthBudgets } from '../src/routes/accounts';
const origin='https://wobble-beach.gg';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
async function fixture(overrides: Record<string,string> = {}) {
  let time=1000; const mails: {email:string;token:string}[]=[]; const store=memoryStore(); const authStore=memoryAuthStore();
  const app=await buildApp({store,hashSecret:hash,newSecret:()=>randomBytes(32).toString('base64url'),auth:{store:authStore,policy:loadAuthPolicy(overrides),now:()=>time,mailer:{async sendLogin(email,link){ mails.push({email,token:decodeURIComponent(link.split('=')[1].split('&')[0])}); }}}});
  let requested=''; // this browser's login-request cookie, as a cookie jar would hold it
  const request=async(cookie=requested)=>{const r=await app.inject({method:'POST',url:'/account/login',headers:{origin,...(cookie?{cookie}:{})},payload:{email:'Player@Example.com'}});const set=r.headers['set-cookie'];if(set)requested=String(set).split(';')[0];return r;};
  const confirm=(token=mails.at(-1)!.token,cookie?:string,bound=requested)=>app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie:[bound,cookie].filter(Boolean).join('; ')},payload:{token,isAdmin:true}});
  const login=async(cookie?:string)=>{await request();const r=await confirm(undefined,cookie);return {response:r,cookie:String(r.headers['set-cookie']).split(';')[0],...r.json<{accountId:string;isAdmin:boolean;csrfToken:string}>()};};
  return {app,store,authStore,mails,request,confirm,login,advance:(n:number)=>{time+=n;}};
}
describe('223 email login and server role',()=>{
  it('exposes explicit email login while guests remain playable without SMTP',async()=>{
    const app=await buildApp({store:memoryStore(),hashSecret:hash,newSecret:()=>randomBytes(32).toString('hex')});
    expect((await app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'p@example.com'}})).statusCode).toBe(503);
    expect((await app.inject({method:'POST',url:'/devices'})).statusCode).toBe(201); await app.close();
  });
  it('confirms only the actively confirming browser, leaves guest docs untouched and ignores client roles',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'10'}); const d=await f.store.createDevice('device');await f.store.upsert(d,[{key:'streak:1',body:{cur:2,best:3},updatedAt:1}]);const before=await f.store.since(d,0,99);
    expect((await f.request()).statusCode).toBe(202); expect(f.mails[0].email).toBe('player@example.com');
    expect((await f.app.inject({url:'/account/confirm?token='+f.mails[0].token})).statusCode).toBe(404);
    expect((await f.app.inject({url:'/account'})).statusCode).toBe(401);
    const r=await f.confirm();expect(r.statusCode).toBe(200);expect(r.json().isAdmin).toBe(false);expect(r.json().email).toBe('player@example.com');
    const me=await f.app.inject({url:'/account',headers:{cookie:String(r.headers['set-cookie']).split(';')[0]}});expect(me.statusCode).toBe(200);expect(me.json().email).toBe('player@example.com');
    expect(String(r.headers['set-cookie'])).toMatch(/Path=\/api; HttpOnly; Secure; SameSite=Strict/);
    expect((await f.confirm()).statusCode).toBe(401);
    const second=await f.login();expect(second.accountId).toBe(r.json().accountId);
    expect(await f.store.since(d,0,99)).toEqual(before);
    await f.authStore.setRole(second.accountId,true);
    expect((await f.app.inject({url:'/account',headers:{cookie:second.cookie,'x-admin':'true'}})).statusCode).toBe(401);
    const admin=await f.login();expect(admin.isAdmin).toBe(true);
    await f.authStore.setRole(admin.accountId,false);expect((await f.app.inject({url:'/account',headers:{cookie:admin.cookie}})).statusCode).toBe(401);
    expect((await f.login()).isAdmin).toBe(false);await f.app.close();
  });
  it('completes a login link only in the browser that requested it',async()=>{
    const f=await fixture();const r=await f.request();expect(r.statusCode).toBe(202);
    expect(String(r.headers['set-cookie'])).toMatch(/^__Secure-wobble_login=[^;]+; Path=\/api; HttpOnly; Secure; SameSite=Strict/);
    const token=f.mails[0].token;
    const missing=await f.confirm(token,undefined,'');expect(missing.statusCode).toBe(401);expect(missing.json()).toEqual({error:'wrong-browser'});
    const other=await f.confirm(token,undefined,'__Secure-wobble_login=other-browser');expect(other.statusCode).toBe(401);expect(other.json()).toEqual({error:'wrong-browser'});
    expect(other.headers['set-cookie']).toBeUndefined();
    const ok=await f.confirm(token);expect(ok.statusCode).toBe(200);
    // The binding cookie is cleared on success, so the replay is a plain invalid link.
    const replay=await f.confirm(token);expect(replay.statusCode).toBe(401);expect(replay.json()).toEqual({error:'invalid-link'});
    // No cookie and no live grant (used, unknown): a dead link is not blamed on the browser.
    const dead=await f.confirm(token,undefined,'');expect(dead.statusCode).toBe(401);expect(dead.json()).toEqual({error:'invalid-link'});
    await f.app.close();
  });
  it('mints a fresh binding secret and never reuses a client-supplied login cookie',async()=>{
    const f=await fixture();const forged='forged-by-client';
    const r=await f.request('__Secure-wobble_login='+forged);expect(r.statusCode).toBe(202);
    const minted=String(r.headers['set-cookie']).split(';')[0];expect(minted).not.toContain(forged);
    expect((await f.confirm(f.mails[0].token,undefined,'__Secure-wobble_login='+forged)).statusCode).toBe(401);
    expect((await f.confirm(f.mails[0].token,undefined,minted)).statusCode).toBe(200);
    await f.app.close();
  });
  it('allows exactly one concurrent redemption and rotates/revokes the replaced session only on success',async()=>{
    const f=await fixture();const first=await f.login();await f.request();const results=await Promise.all([f.confirm(undefined,first.cookie),f.confirm(undefined,first.cookie)]);
    expect(results.map(r=>r.statusCode).sort()).toEqual([200,401]);expect((await f.app.inject({url:'/account',headers:{cookie:first.cookie}})).statusCode).toBe(401);
    const cookie=String(results.find(r=>r.statusCode===200)!.headers['set-cookie']).split(';')[0];
    expect((await f.confirm('wrong',cookie)).statusCode).toBe(401);expect((await f.app.inject({url:'/account',headers:{cookie}})).statusCode).toBe(200);await f.app.close();
  });
  it('rejects missing/cross-origin confirmation and origin/CSRF on every authenticated mutation including guest sync',async()=>{
    const f=await fixture();
    expect((await f.app.inject({method:'POST',url:'/account/login',payload:{email:'p@example.com'}})).statusCode).toBe(403);
    await f.request();expect((await f.app.inject({method:'POST',url:'/account/confirm',headers:{origin},payload:{token:f.mails[0].token}})).statusCode).toBe(403);
    expect((await f.app.inject({method:'POST',url:'/account/confirm',headers:{origin:'https://evil.example','x-wobble-confirm':'1'},payload:{token:f.mails[0].token}})).statusCode).toBe(403);
    const s=await f.login();
    for(const url of ['/account/logout','/v3/sync']) {
      for(const headers of [{cookie:s.cookie},{cookie:s.cookie,origin},{cookie:s.cookie,origin:'https://evil.example','x-csrf-token':s.csrfToken}]) expect((await f.app.inject({method:'POST',url,headers,payload:{docs:[]}})).statusCode).toBe(403);
    }
    expect((await f.app.inject({method:'POST',url:'/account/logout',headers:{cookie:s.cookie,origin,'x-csrf-token':s.csrfToken}})).statusCode).toBe(204);
    expect((await f.app.inject({url:'/account',headers:{cookie:s.cookie}})).statusCode).toBe(401);await f.app.close();
  });
  it('expires tokens exactly at TTL and enforces idle and absolute session deadlines despite polling',async()=>{
    const f=await fixture({AUTH_LOGIN_TTL_MS:'100',AUTH_IDLE_MS:'100',AUTH_ABSOLUTE_MS:'250'});
    await f.request();f.advance(100);expect((await f.confirm()).statusCode).toBe(401);
    const s=await f.login(); const read=()=>f.app.inject({url:'/account',headers:{cookie:s.cookie}});
    f.advance(90);expect((await read()).statusCode).toBe(200);f.advance(90);expect((await read()).statusCode).toBe(200);f.advance(70);expect((await read()).statusCode).toBe(401);
    const idle=await f.login();f.advance(100);expect((await f.app.inject({url:'/account',headers:{cookie:idle.cookie}})).statusCode).toBe(401);await f.app.close();
  });
  it('bounds IP/address mail budgets with neutral known/unknown responses and no extra sends',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'2',AUTH_REQUESTS_PER_IP:'2'});await f.login();expect((await f.request()).json()).toEqual({status:'sent'});expect((await f.request()).statusCode).toBe(429);expect(f.mails).toHaveLength(2);
    expect((await f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'unknown@example.com'}})).statusCode).toBe(429);
    f.advance(60000);expect((await f.request()).statusCode).toBe(202);await f.app.close();
  });
  it('shares IP/session mutation/read budget and token confirmation budget',async()=>{
    const f=await fixture({AUTH_SESSION_PER_SESSION:'2',AUTH_CONFIRM_PER_TOKEN:'2'});const s=await f.login();
    expect((await f.app.inject({url:'/account',headers:{cookie:s.cookie}})).statusCode).toBe(200);
    expect((await f.app.inject({method:'POST',url:'/account/logout',headers:{cookie:s.cookie,origin}})).statusCode).toBe(403);
    expect((await f.app.inject({url:'/account',headers:{cookie:s.cookie}})).statusCode).toBe(429);
    expect((await f.confirm('wrong')).statusCode).toBe(401);expect((await f.confirm('wrong')).statusCode).toBe(401);expect((await f.confirm('wrong')).statusCode).toBe(429);await f.app.close();
  });
  it('shares confirmation IP attempts across tokens and session IP attempts across sessions',async()=>{
    const f=await fixture({AUTH_CONFIRM_PER_IP:'2'});
    expect((await f.confirm('wrong-a')).statusCode).toBe(401);expect((await f.confirm('wrong-b')).statusCode).toBe(401);expect((await f.confirm('wrong-c')).statusCode).toBe(429);await f.app.close();
    const g=await fixture({AUTH_SESSION_PER_IP:'2'});const a=await g.login();const b=await g.login();
    expect((await g.app.inject({url:'/account',headers:{cookie:a.cookie}})).statusCode).toBe(200);
    expect((await g.app.inject({url:'/account',headers:{cookie:b.cookie}})).statusCode).toBe(200);
    expect((await g.app.inject({method:'POST',url:'/account/logout',headers:{cookie:b.cookie,origin,'x-csrf-token':b.csrfToken}})).statusCode).toBe(429);await g.app.close();
  });
  it('keeps a live session when a replacement login grant has expired',async()=>{
    const f=await fixture({AUTH_LOGIN_TTL_MS:'100'});const a=await f.login();await f.request();f.advance(100);
    expect((await f.confirm(undefined,a.cookie)).statusCode).toBe(401);
    expect((await f.app.inject({url:'/account',headers:{cookie:a.cookie}})).statusCode).toBe(200);await f.app.close();
  });
  it.each([false,true])('333 rejects used and default-TTL-expired links with the same error (live session %s)',async signedIn=>{
    const f=await fixture();
    try {
      expect(loadAuthPolicy({}).loginTtlMs).toBe(900000);
      const a=await f.login();const used=f.mails.at(-1)!.token;
      const cookie=signedIn?a.cookie:undefined;
      const replay=await f.confirm(used,cookie);
      expect(replay.statusCode).toBe(401);expect(replay.json()).toEqual({error:'invalid-link'});
      expect(replay.headers['set-cookie']).toBeUndefined();
      await f.request();f.advance(900000);
      const expired=await f.confirm(undefined,cookie);
      expect(expired.statusCode).toBe(401);expect(expired.json()).toEqual({error:'invalid-link'});
      expect(expired.headers['set-cookie']).toBeUndefined();
      expect((await f.app.inject({url:'/account',headers:cookie?{cookie}:{}})).statusCode).toBe(signedIn?200:401);
    } finally {await f.app.close();}
  });
  it('charges unknown session reads to the shared IP budget',async()=>{
    const f=await fixture({AUTH_SESSION_PER_IP:'2'});
    expect((await f.app.inject({url:'/account'})).statusCode).toBe(401);
    expect((await f.app.inject({url:'/account'})).statusCode).toBe(401);
    expect((await f.app.inject({url:'/account'})).statusCode).toBe(429);
    await f.app.close();
  });
  it('charges cookie-based login rotation to the shared session budget without consuming a blocked grant',async()=>{
    const f=await fixture({AUTH_SESSION_PER_SESSION:'1'});const a=await f.login();
    expect((await f.app.inject({url:'/account',headers:{cookie:a.cookie}})).statusCode).toBe(200);
    await f.request();expect((await f.confirm(undefined,a.cookie)).statusCode).toBe(429);
    f.advance(60000);expect((await f.app.inject({url:'/account',headers:{cookie:a.cookie}})).statusCode).toBe(200);
    expect((await f.confirm()).statusCode).toBe(200);await f.app.close();
  });
  it('permits login with unknown or expired prior cookies while enforcing their attempt budget',async()=>{
    const f=await fixture({AUTH_IDLE_MS:'100',AUTH_ABSOLUTE_MS:'1000'});
    await f.request();expect((await f.confirm(undefined,'wobble_session=unknown')).statusCode).toBe(200);
    const a=await f.login();f.advance(100);await f.request();expect((await f.confirm(undefined,a.cookie)).statusCode).toBe(200);await f.app.close();
  });
  it('accepts bare addr-spec plus aliases and rejects display names, comments and controls before sending',async()=>{
    const f=await fixture();
    for(const email of ['<player@example.com>','player(comment)@example.com','a,b@example.com','player@example.com\n','a\u0000b@example.com','Name <player@example.com>']) {
      expect((await f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email}})).statusCode,email).toBe(400);
    }
    expect(f.mails).toHaveLength(0);
    expect((await f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'Player+beach@Example.com'}})).statusCode).toBe(202);
    expect(f.mails[0].email).toBe('player+beach@example.com');await f.app.close();
  });
  it('bounds registry cardinality and removes expired buckets',()=>{
    const b=new AuthBudgets(2);expect(b.take([['a',1],['b',1]],0)).toBe(true);expect(b.take([['c',1]],0)).toBe(false);expect(b.size).toBe(2);expect(b.take([['c',1]],60000)).toBe(true);expect(b.size).toBe(1);
  });
  it('stops growing and keeps other clients working once one address is over its limit',()=>{
    const b=new AuthBudgets(100);let ok=0;
    for(let i=0;i<500;i++) if(b.take([['confirm-ip:a',5],['confirm-token:'+i,3]],0)) ok++;
    expect(ok).toBe(5);expect(b.size).toBe(6);
    expect(b.take([['confirm-ip:b',5],['confirm-token:x',3]],0)).toBe(true);
    expect(b.take([['x',2]],1)).toBe(true);expect(b.take([['x',2]],1)).toBe(true);expect(b.take([['x',2]],1)).toBe(false);
    expect(b.take([['y',0]],1)).toBe(false);expect(b.size).toBe(9);
  });
});
describe('728 login mail caps',()=>{
  const ok=(r:{statusCode:number})=>r.statusCode;
  it('caps one address per hour and per day without sending mail, with the usual 429 shape',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'100',AUTH_REQUESTS_PER_IP:'1000',AUTH_MAIL_PER_ADDRESS_PER_HOUR:'2',AUTH_MAIL_PER_ADDRESS_PER_DAY:'3'});
    expect(ok(await f.request())).toBe(202);expect(ok(await f.request())).toBe(202);
    const hit=await f.request();expect(hit.statusCode).toBe(429);expect(hit.json()).toEqual({error:'rate-limit'});expect(hit.headers['retry-after']).toBe('60');expect(f.mails).toHaveLength(2);
    f.advance(3600000);expect(ok(await f.request())).toBe(202);
    f.advance(3600000);expect(ok(await f.request())).toBe(429);expect(f.mails).toHaveLength(3);
    f.advance(86400000);expect(ok(await f.request())).toBe(202);await f.app.close();
  });
  it('caps all addresses together per hour and per day',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_IP:'1000',AUTH_MAIL_GLOBAL_PER_HOUR:'2',AUTH_MAIL_GLOBAL_PER_DAY:'3'});
    const to=(email:string)=>f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email}});
    expect(ok(await to('a@example.com'))).toBe(202);expect(ok(await to('b@example.com'))).toBe(202);
    const hit=await to('c@example.com');expect(hit.statusCode).toBe(429);expect(hit.json()).toEqual({error:'rate-limit'});expect(f.mails).toHaveLength(2);
    f.advance(3600000);expect(ok(await to('c@example.com'))).toBe(202);
    f.advance(3600000);expect(ok(await to('d@example.com'))).toBe(429);expect(f.mails).toHaveLength(3);await f.app.close();
  });
  it('does not let refused requests drain the global cap',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'1',AUTH_MAIL_GLOBAL_PER_HOUR:'2'});
    await f.request();for(let i=0;i<5;i++)expect(ok(await f.request())).toBe(429);
    expect(ok(await f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'other@example.com'}}))).toBe(202);await f.app.close();
  });
  it('caps one IP per hour and per day across addresses, so one IP cannot drain the global cap',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_IP:'1000',AUTH_MAIL_PER_IP_PER_HOUR:'2',AUTH_MAIL_PER_IP_PER_DAY:'3'});
    const to=(email:string,remoteAddress='10.0.0.1')=>f.app.inject({method:'POST',url:'/account/login',headers:{origin},remoteAddress,payload:{email}});
    expect(ok(await to('a@example.com'))).toBe(202);expect(ok(await to('b@example.com'))).toBe(202);
    const hit=await to('c@example.com');expect(hit.statusCode).toBe(429);expect(hit.json()).toEqual({error:'rate-limit'});
    expect(ok(await to('c@example.com','10.0.0.2'))).toBe(202);expect(f.mails).toHaveLength(3);
    f.advance(3600000);expect(ok(await to('d@example.com'))).toBe(202);
    f.advance(3600000);expect(ok(await to('e@example.com'))).toBe(429);
    f.advance(86400000);expect(ok(await to('e@example.com'))).toBe(202);await f.app.close();
  });
  it('expires each bucket after its own window, whatever the creation order',()=>{
    const b=new AuthBudgets(100);
    expect(b.take([['day',1,86400000]],0)).toBe(true);expect(b.take([['min',1]],1)).toBe(true);expect(b.take([['hour',1,3600000]],2)).toBe(true);
    expect(b.take([['probe',1]],60001)).toBe(true);expect(b.size).toBe(3);
    expect(b.take([['min',1]],60001)).toBe(true);expect(b.take([['hour',1,3600000]],60001)).toBe(false);
    expect(b.take([['hour',1,3600000]],3600002)).toBe(true);expect(b.take([['day',1,86400000]],3600002)).toBe(false);
    expect(b.take([['day',1,86400000]],86400000)).toBe(true);expect(b.size).toBe(1);
  });
  it('has defaults and rejects bad values',()=>{
    const p=loadAuthPolicy({});expect([p.mailPerIpPerHour,p.mailPerIpPerDay]).toEqual([30,100]);expect([p.mailPerAddressPerHour,p.mailPerAddressPerDay,p.mailGlobalPerHour,p.mailGlobalPerDay]).toEqual([10,20,500,2000]);
    expect(()=>loadAuthPolicy({AUTH_MAIL_GLOBAL_PER_DAY:'0'})).toThrow(/AUTH_MAIL_GLOBAL_PER_DAY/);
  });
});
