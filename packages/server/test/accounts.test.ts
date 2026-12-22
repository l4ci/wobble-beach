import { EMAIL_SAMPLES } from '../../../tests/support/email-samples';
import { normalizedEmail } from '@wobble/shared';
import { memoryWorld } from '../src/memory-world';
import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { testApp } from './test-app';
import { loadAuthPolicy } from '../src/auth-config';
import { AuthBudgets } from '../src/http/auth-budgets';
const origin='https://wobble-beach.gg';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
async function fixture(overrides: Record<string,string> = {}, newCode?: () => string) {
  let time=1000; const mails: {email:string;token:string;code?:string;link:string;lang?:string}[]=[]; const { store, auth: authStore } = memoryWorld();
  const app=await testApp({store,newSecret:()=>randomBytes(32).toString('base64url'),now:()=>time,auth:{store:authStore,policy:loadAuthPolicy(overrides),newCode,mailer:{async sendSignOutCode(){},async sendLogin(email,link,_purpose,code,...extra:unknown[]){ mails.push({email,link,code,...(typeof extra[0]==='string'?{lang:extra[0]}:{}),token:decodeURIComponent(link.split('=')[1]!.split('&')[0]!)}); }}}});
  let requested=''; // this browser's login-request cookie, as a cookie jar would hold it
  const request=async(cookie=requested,email='Player@Example.com')=>{const r=await app.inject({method:'POST',url:'/account/login',headers:{origin,...(cookie?{cookie}:{})},payload:{email}});const set=r.headers['set-cookie'];if(set)requested=String(set).split(';')[0]!;return r;};
  // Like a browser, a received success clears the login-request cookie; a lost response (`lose`) leaves it in place.
  const confirm=async(token=mails.at(-1)!.token,cookie?:string,bound=requested,lose=false)=>{const r=await app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie:[bound,cookie].filter(Boolean).join('; ')},payload:{token}});if(r.statusCode===200&&!lose&&bound===requested)requested='';return r;};
  const login=async(cookie?:string)=>{await request();const r=await confirm(undefined,cookie);return {response:r,cookie:String(r.headers['set-cookie']).split(';')[0],...r.json<{accountId:string;isAdmin:boolean;csrfToken:string}>()};};
  const submitCode=async(code:unknown,bound=requested,headers:Record<string,string>={})=>{const r=await app.inject({method:'POST',url:'/account/login/code',headers:{origin,...(bound?{cookie:bound}:{}),...headers},payload:{code}});if(r.statusCode===200&&bound===requested)requested='';return r;};
  return {app,store,authStore,mails,request,confirm,login,submitCode,cookie:()=>requested,now:()=>time,advance:(n:number)=>{time+=n;}};
}
describe('2216 shared email rule parity', () => {
  it.each(EMAIL_SAMPLES)('keeps the existing route decision for %s', async (email, normalized) => {
    const f = await fixture();
    try {
      const response = await f.request(undefined, email);
      expect(response.statusCode).toBe(normalized === null ? 400 : 202);
      expect(normalizedEmail(email)).toBe(normalized);
      if (normalized === null) {
        expect(response.json()).toEqual({ error: 'email' });
        expect(f.mails).toHaveLength(0);
      } else expect(f.mails[0]?.email).toBe(normalized);
    } finally { await f.app.close(); }
  });
  it.each([undefined, null, 42, {}, []])('rejects a non-string email %s', value => {
    expect(normalizedEmail(value)).toBeNull();
  });
});
describe('223 email login and server role',()=>{
  it('2529 isolates passive reads and heartbeats from the change budget', async () => {
    const f = await fixture({ AUTH_SESSION_PER_SESSION: '2' });
    try {
      const s = await f.login();
      const headers = { cookie: s.cookie, origin };
      // Failed CSRF still costs a change; neither request revokes the session.
      for (let i = 0; i < 2; i++) expect((await f.app.inject({ method: 'POST', url: '/account/logout', headers })).statusCode).toBe(403);
      expect((await f.app.inject({ url: '/account', headers })).statusCode).toBe(200);
      expect((await f.app.inject({ method: 'POST', url: '/account/heartbeat', headers: { ...headers, 'x-csrf-token': s.csrfToken } })).statusCode).toBe(204);
      const hit = await f.app.inject({ method: 'POST', url: '/account/logout', headers: { ...headers, 'x-csrf-token': s.csrfToken } });
      expect([hit.statusCode, hit.headers['retry-after'], hit.json()]).toEqual([429, '60', { error: 'rate-limit' }]);
    } finally { await f.app.close(); }
  });
  it.each(['session', 'confirm', 'code'] as const)('keeps the %s reply usable when tag assignment fails',async route=>{
    const f=await fixture();
    const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
    try {
      const first=await f.login();
      const ensureTag=vi.spyOn(f.authStore,'ensureTag').mockRejectedValue(Object.assign(new Error('lock timeout'),{code:'55P03'}));
      if(route!=='session')await f.request();
      const response=route==='session'
        ?await f.app.inject({url:'/account',headers:{cookie:first.cookie}})
        :route==='confirm'?await f.confirm():await f.submitCode(f.mails.at(-1)!.code);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({accountId:first.accountId,email:'player@example.com',isAdmin:false,csrfToken:expect.any(String)});
      expect(response.json()).not.toHaveProperty('tag');
      expect(warn).toHaveBeenCalledExactlyOnceWith('account number assignment failed');
      ensureTag.mockRestore();
      const cookie=route==='session'?first.cookie:String(response.headers['set-cookie']).split(';')[0];
      const retry=await f.app.inject({url:'/account',headers:{cookie}});
      expect(retry.statusCode).toBe(200);
      expect(retry.json().tag).toBe(first.response.json().tag);
    } finally {warn.mockRestore();await f.app.close();}
  });
  it('GET /account carries a fixed server tag, also on confirm and code sign-in',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'20'});
    const first=await f.login();const tag=first.response.json().tag;
    expect(tag).toEqual(expect.any(Number));expect(tag).toBeGreaterThanOrEqual(1000);expect(tag).toBeLessThanOrEqual(9999);
    const read=await f.app.inject({url:'/account',headers:{cookie:first.cookie}});expect(read.json().tag).toBe(tag);
    await f.request();const code=await f.submitCode(f.mails.at(-1)!.code);expect(code.statusCode).toBe(200);expect(code.json().tag).toBe(tag);
    expect((await f.login()).response.json().tag).toBe(tag);
    await f.app.close();
  });
  it('exposes explicit email login while guests remain playable without SMTP',async()=>{
    const app=await testApp();
    expect((await app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'p@example.com'}})).statusCode).toBe(503);
    expect((await app.inject({method:'POST',url:'/devices'})).statusCode).toBe(201); await app.close();
  });
  it('confirms only the actively confirming browser, leaves guest docs untouched and ignores client roles',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'10'}); const d=await f.store.createDevice('device');await f.store.upsert(d,[{key:'streak:1',body:{cur:2,best:3},updatedAt:1}]);const before=await f.store.since(d,0,99);
    expect((await f.request()).statusCode).toBe(202); expect(f.mails[0]!.email).toBe('player@example.com');
    expect((await f.app.inject({url:'/account/confirm?token='+f.mails[0]!.token})).statusCode).toBe(404);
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
    const token=f.mails[0]!.token;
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
    expect((await f.confirm(f.mails[0]!.token,undefined,'__Secure-wobble_login='+forged)).statusCode).toBe(401);
    expect((await f.confirm(f.mails[0]!.token,undefined,minted)).statusCode).toBe(200);
    await f.app.close();
  });
  it('treats a concurrent second redemption from the same browser as a retry that keeps both cookies live',async()=>{
    const f=await fixture();const first=await f.login();await f.request();const results=await Promise.all([f.confirm(undefined,first.cookie),f.confirm(undefined,first.cookie)]);
    expect(results.map(r=>r.statusCode)).toEqual([200,200]);expect((await f.app.inject({url:'/account',headers:{cookie:first.cookie}})).statusCode).toBe(401);
    for(const r of results){const cookie=String(r.headers['set-cookie']).split(';')[0];expect((await f.app.inject({url:'/account',headers:{cookie}})).statusCode).toBe(200);}
    await f.app.close();
  });
  it('rejects missing/cross-origin confirmation and origin/CSRF on every authenticated mutation including guest sync',async()=>{
    const f=await fixture();
    expect((await f.app.inject({method:'POST',url:'/account/login',payload:{email:'p@example.com'}})).statusCode).toBe(403);
    await f.request();expect((await f.app.inject({method:'POST',url:'/account/confirm',headers:{origin},payload:{token:f.mails[0]!.token}})).statusCode).toBe(403);
    expect((await f.app.inject({method:'POST',url:'/account/confirm',headers:{origin:'https://evil.example','x-wobble-confirm':'1'},payload:{token:f.mails[0]!.token}})).statusCode).toBe(403);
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
  it('keeps the change and token confirmation budgets strict',async()=>{
    const f=await fixture({AUTH_SESSION_PER_SESSION:'2',AUTH_CONFIRM_PER_TOKEN:'2'});const s=await f.login();
    expect((await f.app.inject({url:'/account',headers:{cookie:s.cookie}})).statusCode).toBe(200);
    expect((await f.app.inject({method:'POST',url:'/account/logout',headers:{cookie:s.cookie,origin}})).statusCode).toBe(403);
    expect((await f.app.inject({method:'POST',url:'/account/logout',headers:{cookie:s.cookie,origin}})).statusCode).toBe(403);
    expect((await f.app.inject({method:'POST',url:'/account/logout',headers:{cookie:s.cookie,origin}})).statusCode).toBe(429);
    await f.request();const token=f.mails.at(-1)!.token;const other='__Secure-wobble_login=other-browser';
    expect((await f.confirm(token,undefined,other)).statusCode).toBe(401);expect((await f.confirm(token,undefined,other)).statusCode).toBe(401);expect((await f.confirm(token,undefined,other)).statusCode).toBe(429);await f.app.close();
  });
  it('shares confirmation IP attempts across tokens and session IP attempts across sessions',async()=>{
    const f=await fixture({AUTH_CONFIRM_PER_IP:'2'});
    expect((await f.confirm('wrong-a')).statusCode).toBe(401);expect((await f.confirm('wrong-b')).statusCode).toBe(401);expect((await f.confirm('wrong-c')).statusCode).toBe(429);await f.app.close();
    const g=await fixture({AUTH_SESSION_PER_IP:'2'});
    for (const c of ['a','b']) expect((await g.app.inject({url:'/account',headers:{cookie:'__Secure-wobble_session='+c}})).statusCode).toBe(401);
    expect((await g.app.inject({url:'/account',headers:{cookie:'__Secure-wobble_session=c'}})).statusCode).toBe(429);await g.app.close();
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
  it('1231 a flood of requests without valid credentials never refuses a valid session on the same IP',async()=>{
    const f=await fixture({AUTH_SESSION_PER_IP:'3'});const a=await f.login();const b=await f.login();
    const flood=[await f.app.inject({url:'/account'}),await f.app.inject({url:'/account',headers:{cookie:'__Secure-wobble_session=made-up'}}),
      await f.app.inject({url:'/account'}),await f.app.inject({url:'/account'})];
    expect(flood.map(r=>r.statusCode)).toEqual([401,401,401,429]);
    // Both accounts share the IP and keep working although the IP's failure budget is spent.
    for (const s of [a,b,a,b]) expect((await f.app.inject({url:'/account',headers:{cookie:s.cookie}})).statusCode).toBe(200);
    expect((await f.app.inject({method:'POST',url:'/account/heartbeat',headers:{cookie:a.cookie,origin,'x-csrf-token':a.csrfToken}})).statusCode).toBe(204);
    // A login that rotates a live prior cookie is not charged to the IP either.
    await f.request();expect((await f.confirm(undefined,b.cookie)).statusCode).toBe(200);
    await f.app.close();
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
    expect((await f.app.inject({method:'POST',url:'/account/logout',headers:{cookie:a.cookie,origin}})).statusCode).toBe(403);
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
    expect(f.mails[0]!.email).toBe('player+beach@example.com');await f.app.close();
  });
  it('bounds registry cardinality and removes expired buckets',()=>{
    const b=new AuthBudgets(2);expect(b.take([['a',1],['b',1]],0)).toBe(true);expect(b.take([['c',1]],0)).toBe(false);expect(b.size).toBe(2);expect(b.take([['c',1]],60000)).toBe(true);expect(b.size).toBe(1);
  });
  it.each([0,1])('charges neither registry when registry %i refuses a combined request',blocked=>{
    const first=new AuthBudgets(1),second=new AuthBudgets(1);
    const full=blocked===0?first:second,free=blocked===0?second:first;
    expect(full.take([['full',1]],0)).toBe(true);
    // Both an exhausted existing key and a new key over capacity leave the other registry untouched.
    for(const key of ['full','overflow']) {
      expect(AuthBudgets.takeAll([[first,[[blocked===0?key:'free',1]]],[second,[[blocked===1?key:'free',1]]]],0)).toBe(false);
      expect(free.size).toBe(0);
    }
    expect(free.take([['free',1]],0)).toBe(true);
    expect(AuthBudgets.takeAll([[first,[['after-expiry',1]]],[second,[['after-expiry',1]]]],60000)).toBe(true);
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
    const f=await fixture({AUTH_REQUESTS_PER_IP:'1000',AUTH_MAIL_NEW_GLOBAL_PER_HOUR:'2',AUTH_MAIL_NEW_GLOBAL_PER_DAY:'3'});
    const to=(email:string)=>f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email}});
    expect(ok(await to('a@example.com'))).toBe(202);expect(ok(await to('b@example.com'))).toBe(202);
    const hit=await to('c@example.com');expect(hit.statusCode).toBe(202);expect(hit.json()).toEqual({status:'sent'});expect(f.mails).toHaveLength(2);
    f.advance(3600000);expect(ok(await to('c@example.com'))).toBe(202);expect(f.mails).toHaveLength(3);
    f.advance(3600000);expect(ok(await to('d@example.com'))).toBe(202);expect(f.mails).toHaveLength(3);await f.app.close();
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

describe('sign-in code next to the link',()=>{
  const wrongOf=(code:string)=>code==='000000'?'000001':'000000';
  it('mails the code beside the link and never puts the binding or a hash of the code in the mail',async()=>{
    const f=await fixture();const r=await f.request();const secret=String(r.headers['set-cookie']).split(';')[0]!.split('=')[1];
    const mail=f.mails[0];expect(mail!.code).toMatch(/^\d{6}$/);expect(mail!.link).not.toContain(secret);expect(mail!.link).not.toContain(mail!.code!);
    expect(JSON.stringify(mail)).not.toContain(hash('login-code:'+secret+':'+mail!.code));await f.app.close();
  });
  it('stores only a hash of the code, in the same grant as the link token',async()=>{
    const f=await fixture({},()=>'123456');const issued:{hash:string;codeHash?:string;requestHash:string}[]=[];const issue=f.authStore.issue.bind(f.authStore);f.authStore.issue=async(g,now)=>{issued.push(g);return issue(g,now);};
    await f.request();expect(issued).toHaveLength(1);expect(issued[0]!.codeHash).toMatch(/^[0-9a-f]{64}$/);expect(JSON.stringify(issued[0])).not.toContain('123456');
    expect(issued[0]!.codeHash).not.toBe(hash('123456'));await f.app.close();
  });
  it('signs in with the correct code and gives the same result as the link',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'10'});await f.request();const viaCode=await f.submitCode(f.mails[0]!.code);
    expect(viaCode.statusCode).toBe(200);const body=viaCode.json<{accountId:string;isAdmin:boolean;email:string;csrfToken:string}>();
    expect(body).toMatchObject({isAdmin:false,email:'player@example.com',firstActivation:true});expect(Object.keys(body).sort()).toEqual(['accountId','csrfToken','email','firstActivation','isAdmin','tag']);
    const cookies=[viaCode.headers['set-cookie']].flat().map(String);expect(cookies[0]).toMatch(/^wobble_session=[^;]+; Path=\/api; HttpOnly; Secure; SameSite=Strict/);expect(cookies[1]).toMatch(/^__Secure-wobble_login=;.*Max-Age=0/);
    const me=await f.app.inject({url:'/account',headers:{cookie:cookies[0]!.split(';')[0]}});expect(me.statusCode).toBe(200);expect(me.json().accountId).toBe(body.accountId);expect(me.json().csrfToken).toBe(body.csrfToken);expect(me.json()).not.toHaveProperty('firstActivation');
    await f.request();const viaLink=await f.confirm();expect(viaLink.statusCode).toBe(200);expect(viaLink.json().accountId).toBe(body.accountId);
    expect(Object.keys(viaLink.json()).sort()).toEqual(Object.keys(body).sort());expect(viaLink.json().firstActivation).toBe(false);await f.app.close();
  });
  it('keeps leading zeros',async()=>{
    const f=await fixture({},()=>'000042');await f.request();expect(f.mails[0]!.code).toBe('000042');
    expect((await f.submitCode('000042')).statusCode).toBe(200);await f.app.close();
  });
  it('rejects a wrong code, leaves the request usable and still accepts the right code',async()=>{
    const f=await fixture();await f.request();const code=f.mails[0]!.code!;
    const bad=await f.submitCode(wrongOf(code));expect(bad.statusCode).toBe(401);expect(bad.json()).toEqual({error:'wrong-code'});expect(bad.headers['set-cookie']).toBeUndefined();
    expect((await f.submitCode(code)).statusCode).toBe(200);await f.app.close();
  });
  it('limits wrong guesses per login request and then refuses even the right code',async()=>{
    const f=await fixture({AUTH_CONFIRM_PER_TOKEN:'100',AUTH_CONFIRM_PER_IP:'100'});await f.request();const code=f.mails[0]!.code!;
    for(let i=1;i<=4;i++){const r=await f.submitCode(wrongOf(code));expect(r.statusCode).toBe(401);expect(r.json()).toEqual({error:'wrong-code'});}
    const fifth=await f.submitCode(wrongOf(code));expect(fifth.statusCode).toBe(429);expect(fifth.json()).toEqual({error:'too-many-attempts'});
    const right=await f.submitCode(code);expect(right.statusCode).toBe(429);expect(right.json()).toEqual({error:'too-many-attempts'});expect(right.headers['set-cookie']).toBeUndefined();
    // A new mail is a new request with its own count.
    await f.request();expect((await f.submitCode(f.mails[1]!.code)).statusCode).toBe(200);await f.app.close();
  });
  it('counts the attempt limit from the policy',async()=>{
    expect(loadAuthPolicy({}).loginCodeAttempts).toBe(5);expect(loadAuthPolicy({AUTH_LOGIN_CODE_ATTEMPTS:'2'}).loginCodeAttempts).toBe(2);expect(()=>loadAuthPolicy({AUTH_LOGIN_CODE_ATTEMPTS:'0'})).toThrow();
    const f=await fixture({AUTH_LOGIN_CODE_ATTEMPTS:'2'});await f.request();const code=f.mails[0]!.code!;
    expect((await f.submitCode(wrongOf(code))).statusCode).toBe(401);expect((await f.submitCode(wrongOf(code))).statusCode).toBe(429);expect((await f.submitCode(code)).statusCode).toBe(429);await f.app.close();
  });
  it('expires the code together with the link',async()=>{
    const f=await fixture();await f.request();const code=f.mails[0]!.code!;f.advance(15*60*1000);
    const late=await f.submitCode(code);expect(late.statusCode).toBe(401);expect(late.json()).toEqual({error:'expired'});
    expect((await f.confirm()).statusCode).toBe(401);await f.app.close();
  });
  it('ends the link when the code was used and the code when the link was used',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'10'});await f.request();const [usedCode,token]=[f.mails[0]!.code!,f.mails[0]!.token];
    expect((await f.submitCode(usedCode)).statusCode).toBe(200);
    const link=await f.confirm(token);expect(link.statusCode).toBe(401);expect(link.json()).toEqual({error:'invalid-link'});
    expect((await f.submitCode(usedCode)).json()).toEqual({error:'expired'});
    // The other way round: the link first, then the code of the same request.
    await f.request();expect((await f.confirm(f.mails[1]!.token)).statusCode).toBe(200);
    const after=await f.submitCode(f.mails[1]!.code);expect(after.statusCode).toBe(401);expect(after.json()).toEqual({error:'expired'});await f.app.close();
  });
  it('rejects the code in any browser without the request binding, and does not count those tries',async()=>{
    const f=await fixture();await f.request();const code=f.mails[0]!.code!;
    const none=await f.submitCode(code,'');expect(none.statusCode).toBe(401);expect(none.json()).toEqual({error:'expired'});
    const other=await f.submitCode(code,'__Secure-wobble_login=other-browser');expect(other.statusCode).toBe(401);expect(other.json()).toEqual({error:'expired'});
    expect(other.headers['set-cookie']).toBeUndefined();
    // The owner still has every guess left and the right code works.
    expect((await f.submitCode(code)).statusCode).toBe(200);await f.app.close();
  });
  it('rejects a code that is not exactly six digits without counting a guess',async()=>{
    const f=await fixture({AUTH_LOGIN_CODE_ATTEMPTS:'1'});await f.request();const code=f.mails[0]!.code!;
    for(const bad of ['12345','1234567','12 456','abcdef',123456,null,undefined,['123456']]){const r=await f.submitCode(bad);expect(r.statusCode).toBe(400);expect(r.json()).toEqual({error:'code'});}
    expect((await f.submitCode(code)).statusCode).toBe(200);await f.app.close();
  });
  it('checks the origin and charges only the per-IP confirm budget',async()=>{
    const f=await fixture();await f.request();const code=f.mails[0]!.code!;
    expect((await f.submitCode(code,undefined,{origin:'https://evil.example'})).statusCode).toBe(403);
    const g=await fixture({AUTH_LOGIN_CODE_ATTEMPTS:'20',AUTH_CONFIRM_PER_IP:'3'});await g.request();
    const codes=[];for(let i=0;i<4;i++)codes.push((await g.submitCode(wrongOf(g.mails[0]!.code!))).statusCode);
    expect(codes).toEqual([401,401,401,429]);
    const limited=await g.submitCode(wrongOf(g.mails[0]!.code!));expect(limited.json()).toEqual({error:'rate-limit'});expect(limited.headers['retry-after']).toBe('60');
    await f.app.close();await g.app.close();
  });
  it('answers too-many-attempts, not rate-limit, on the fifth wrong code within a minute',async()=>{
    const f=await fixture();await f.request();const code=f.mails[0]!.code!;
    const answers=[];for(let i=0;i<6;i++)answers.push((await f.submitCode(wrongOf(code))).json().error);
    expect(answers).toEqual(['wrong-code','wrong-code','wrong-code','wrong-code','too-many-attempts','too-many-attempts']);await f.app.close();
  });
  it('keeps the link of a mail usable after its code is locked',async()=>{
    // Ruling for #882: the attempt limit protects the 6-digit code only. The link carries a 256-bit secret and needs no limit.
    const f=await fixture();await f.request();const code=f.mails[0]!.code!;
    for(let i=0;i<5;i++)await f.submitCode(wrongOf(code));
    expect((await f.submitCode(code)).statusCode).toBe(429);expect((await f.confirm()).statusCode).toBe(200);await f.app.close();
  });
  it('answers 503 without an account backend',async()=>{
    const app=await testApp();
    expect((await app.inject({method:'POST',url:'/account/login/code',headers:{origin,cookie:'__Secure-wobble_login=x'},payload:{code:'123456'}})).statusCode).toBe(503);await app.close();
  });
  it('replaces an existing session when the code signs in again, like the link',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'10'});const first=await f.login();await f.request();
    const r=await f.app.inject({method:'POST',url:'/account/login/code',headers:{origin,cookie:[f.cookie(),first.cookie].join('; ')},payload:{code:f.mails.at(-1)!.code}});
    expect(r.statusCode).toBe(200);expect((await f.app.inject({url:'/account',headers:{cookie:first.cookie}})).statusCode).toBe(401);await f.app.close();
  });
});

describe('auth budgets under unauthenticated traffic (#812)',()=>{
  it('configures address capacity separately and rejects invalid capacities (#1858)',()=>{
    expect(loadAuthPolicy({}).mailAddressBucketCapacity).toBe(10000);
    expect(loadAuthPolicy({AUTH_BUCKET_CAPACITY:'7',AUTH_MAIL_ADDRESS_BUCKET_CAPACITY:'6'})).toMatchObject({bucketCapacity:7,mailAddressBucketCapacity:6});
    expect(loadAuthPolicy({AUTH_BUCKET_CAPACITY:'7'}).mailAddressBucketCapacity).toBe(10000);
    expect(loadAuthPolicy({AUTH_BUCKET_CAPACITY:'7',AUTH_MAIL_ADDRESS_BUCKET_CAPACITY:''}).mailAddressBucketCapacity).toBe(10000);
    for(const value of ['0','-1','1.5','1000001','NaN'])expect(()=>loadAuthPolicy({AUTH_MAIL_ADDRESS_BUCKET_CAPACITY:value})).toThrow(/AUTH_MAIL_ADDRESS_BUCKET_CAPACITY/);
  });
  it('does not charge IP or global mail budgets when an existing address counter refuses mail (#1858)',async()=>{
    const f=await fixture({AUTH_MAIL_ADDRESS_BUCKET_CAPACITY:'3',AUTH_REQUESTS_PER_ADDRESS:'1',AUTH_REQUESTS_PER_IP:'2',AUTH_MAIL_NEW_GLOBAL_PER_HOUR:'2'});
    try {
      const to=(email:string)=>f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email}});
      expect((await to('player@example.com')).statusCode).toBe(202);
      for(let i=0;i<5;i++)expect((await to('player@example.com')).statusCode).toBe(429);
      // The remaining IP request and global mail slot can send to an untracked address.
      expect((await to('overflow@example.com')).statusCode).toBe(202);
      expect(f.mails).toHaveLength(2);
      expect((await to('another@example.com')).statusCode).toBe(429);
    } finally {await f.app.close();}
  });
  it('keeps new-client login, confirm and session budgets usable when the address registry is full (#1858)',async()=>{
    const f=await fixture({AUTH_BUCKET_CAPACITY:'30',AUTH_MAIL_ADDRESS_BUCKET_CAPACITY:'6',AUTH_REQUESTS_PER_IP:'100'});
    try {
      const signedIn=await f.login();
      const to=(email:string,remoteAddress='10.0.0.1')=>f.app.inject({method:'POST',url:'/account/login',headers:{origin},remoteAddress,payload:{email}});
      expect((await to('invented-0@example.com')).statusCode).toBe(202);
      // Both addresses occupy three buckets; this address has never requested mail.
      const real=await to('first-login@example.com','10.0.0.2');
      expect(real.statusCode).toBe(202);
      expect(f.mails.map(m=>m.email)).toEqual(['player@example.com','invented-0@example.com','first-login@example.com']);
      expect((await f.app.inject({url:'/account',headers:{cookie:signedIn.cookie},remoteAddress:'10.0.0.3'})).statusCode).toBe(200);
      const confirmed=await f.app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie:String(real.headers['set-cookie']).split(';')[0]!},remoteAddress:'10.0.0.4',payload:{token:f.mails.at(-1)!.token}});
      expect(confirmed.statusCode).toBe(200);
      expect((await f.app.inject({url:'/account',headers:{cookie:String(confirmed.headers['set-cookie']).split(';')[0]!},remoteAddress:'10.0.0.5'})).statusCode).toBe(200);
    } finally {await f.app.close();}
  });
  it('bounds address storage without evicting live counters at capacity (#1858)',()=>{
    const b=new AuthBudgets(3,'skip-new');
    expect(b.take([['minute',2],['hour',2,3600000],['day',2,86400000]],0)).toBe(true);
    for(let i=0;i<500;i++)expect(b.take([[`invented-${i}`,1]],0)).toBe(true);
    expect(b.size).toBe(3);
    expect(b.take([['minute',2],['hour',2,3600000],['day',2,86400000]],0)).toBe(true);
    expect(b.take([['minute',2]],0)).toBe(false);
    expect(b.take([['hour',2,3600000]],0)).toBe(false);
    expect(b.take([['day',2,86400000]],0)).toBe(false);
  });
  it('keeps an address usable after its minute bucket expires and another address takes the space (#1858)',async()=>{
    const f=await fixture({AUTH_MAIL_ADDRESS_BUCKET_CAPACITY:'3',AUTH_REQUESTS_PER_ADDRESS:'1',AUTH_MAIL_PER_ADDRESS_PER_HOUR:'2'});
    try {
      expect((await f.request()).statusCode).toBe(202);
      f.advance(61000);
      // Only the player's hour/day counters remain; the invented address fills the free slot.
      expect((await f.request(undefined,'invented@example.com')).statusCode).toBe(202);
      expect((await f.request()).statusCode).toBe(202);
      expect(f.mails.map(m=>m.email)).toEqual(['player@example.com','invented@example.com','player@example.com']);
      // The retained hour counter still refuses mail, even without a new minute counter.
      expect((await f.request()).statusCode).toBe(429);
      expect(f.mails).toHaveLength(3);
    } finally {await f.app.close();}
  });
  it.each([
    ['AUTH_REQUESTS_PER_IP',429],
    ['AUTH_MAIL_PER_IP_PER_HOUR',429],
    ['AUTH_MAIL_PER_IP_PER_DAY',429],
    ['AUTH_MAIL_NEW_GLOBAL_PER_HOUR',202],
    ['AUTH_MAIL_NEW_GLOBAL_PER_DAY',202],
  ] as const)('still enforces %s when new address counters do not fit (#1858)',async(setting,status)=>{
    const f=await fixture({AUTH_MAIL_ADDRESS_BUCKET_CAPACITY:'3',[setting]:'2'});
    try {
      const to=(email:string)=>f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email}});
      expect((await to('invented@example.com')).statusCode).toBe(202);
      expect((await to('first-login@example.com')).statusCode).toBe(202);
      expect(f.mails.map(m=>m.email)).toEqual(['invented@example.com','first-login@example.com']);
      expect((await to('another@example.com')).statusCode).toBe(status);
      expect(f.mails).toHaveLength(2);
    } finally {await f.app.close();}
  });
  it('does not create per-session or per-token buckets for made-up cookies and tokens',async()=>{
    const f=await fixture({AUTH_BUCKET_CAPACITY:'30',AUTH_SESSION_PER_IP:'1000',AUTH_CONFIRM_PER_IP:'1000'});const s=await f.login();
    for(let i=0;i<20;i++){
      expect((await f.app.inject({url:'/account',headers:{cookie:`wobble_session=made-up-${i}`}})).statusCode).toBe(401);
      expect((await f.confirm(`made-up-token-${i}`,undefined,'')).statusCode).toBe(401);
      expect((await f.submitCode('123456',`__Secure-wobble_login=made-up-${i}`)).statusCode).toBe(401);
    }
    expect((await f.app.inject({url:'/account',headers:{cookie:s.cookie},remoteAddress:'10.9.9.9'})).statusCode).toBe(200);await f.app.close();
  });
  it('still charges the read bucket of a live session',async()=>{
    const f=await fixture({AUTH_SESSION_READS_PER_SESSION:'2'});const s=await f.login();
    expect((await f.app.inject({url:'/account',headers:{cookie:s.cookie}})).statusCode).toBe(200);
    expect((await f.app.inject({url:'/account',headers:{cookie:s.cookie}})).statusCode).toBe(200);
    expect((await f.app.inject({url:'/account',headers:{cookie:s.cookie}})).statusCode).toBe(429);await f.app.close();
  });
  it('stops changes at the default budget of 60 a minute, and lets them in again a minute later (#1655)',async()=>{
    const f=await fixture({AUTH_SESSION_PER_IP:'1000'});const s=await f.login();const get=()=>f.app.inject({method:'POST',url:'/account/logout',headers:{cookie:s.cookie,origin}});
    for(let i=0;i<60;i++)expect((await get()).statusCode).toBe(403);
    const hit=await get();expect(hit.statusCode).toBe(429);expect(hit.json()).toEqual({error:'rate-limit'});expect(hit.headers['retry-after']).toBe('60');
    for(let i=0;i<20;i++)expect((await get()).statusCode).toBe(429);
    f.advance(60000);expect((await get()).statusCode).toBe(403);await f.app.close();
  });
});
describe('mail to unknown addresses has its own global budget (#813)',()=>{
  const ok=(r:{statusCode:number})=>r.statusCode;
  it('does not block login links for an existing account once the new-address budget is used up',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_IP:'1000',AUTH_REQUESTS_PER_ADDRESS:'100',AUTH_MAIL_PER_ADDRESS_PER_HOUR:'1000',AUTH_MAIL_PER_ADDRESS_PER_DAY:'10000',AUTH_MAIL_PER_IP_PER_HOUR:'1000',AUTH_MAIL_PER_IP_PER_DAY:'1000',AUTH_MAIL_NEW_GLOBAL_PER_HOUR:'3',AUTH_MAIL_NEW_GLOBAL_PER_DAY:'3'});
    await f.login();const to=(email:string)=>f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email}});
    expect(ok(await to('a@example.com'))).toBe(202);expect(ok(await to('b@example.com'))).toBe(202);
    const hit=await to('c@example.com');const fresh=await to('d@example.com');
    // Refused and accepted unknown addresses look the same, so the reply does not show that an address has no account.
    expect(hit.statusCode).toBe(202);expect(hit.json()).toEqual({status:'sent'});expect(f.mails.map(m=>m.email)).not.toContain('c@example.com');
    expect(Object.keys(hit.headers).sort()).toEqual(Object.keys(fresh.headers).sort());expect(hit.headers['retry-after']).toBeUndefined();expect(String(hit.headers['set-cookie'])).toMatch(/^__Secure-wobble_login=[^;]+; Path=\/api; HttpOnly; Secure; SameSite=Strict; Max-Age=/);
    const before=f.mails.length;const known=await f.request();expect(known.statusCode).toBe(202);expect(known.json()).toEqual({status:'sent'});expect(f.mails).toHaveLength(before+1);await f.app.close();
  });
  it('keeps the existing global caps for existing accounts and gives both paths the same reply',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_IP:'1000',AUTH_REQUESTS_PER_ADDRESS:'100',AUTH_MAIL_PER_ADDRESS_PER_HOUR:'1000',AUTH_MAIL_PER_ADDRESS_PER_DAY:'10000',AUTH_MAIL_PER_IP_PER_HOUR:'1000',AUTH_MAIL_PER_IP_PER_DAY:'1000',AUTH_MAIL_GLOBAL_PER_HOUR:'2',AUTH_MAIL_GLOBAL_PER_DAY:'2'});
    await f.login();const fresh=await f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'new@example.com'}});
    const known=await f.request();expect(known.statusCode).toBe(fresh.statusCode);expect(known.json()).toEqual(fresh.json());
    expect(ok(await f.request())).toBe(202);expect(ok(await f.request())).toBe(429);
    expect(ok(await f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'second-new@example.com'}}))).toBe(202);await f.app.close();
  });
});
describe('a lost confirm response (#859)',()=>{
  it('signs the same browser in again within the retry window, with a fresh session',async()=>{
    const f=await fixture();await f.request();const token=f.mails[0]!.token;const bound=f.cookie();
    const lost=await f.confirm(token,undefined,bound,true);expect(lost.statusCode).toBe(200);
    const retry=await f.confirm(token,undefined,bound,true);expect(retry.statusCode).toBe(200);
    const a=String(lost.headers['set-cookie']).split(';')[0],b=String(retry.headers['set-cookie']).split(';')[0];expect(b).not.toBe(a);
    expect(retry.json().accountId).toBe(lost.json().accountId);expect((await f.app.inject({url:'/account',headers:{cookie:b}})).statusCode).toBe(200);await f.app.close();
  });
  it('still refuses another browser, a missing cookie and a retry after the window',async()=>{
    const f=await fixture();await f.request();const token=f.mails[0]!.token;const bound=f.cookie();
    expect((await f.confirm(token,undefined,bound,true)).statusCode).toBe(200);
    const other=await f.confirm(token,undefined,'__Secure-wobble_login=other-browser');expect(other.statusCode).toBe(401);expect(other.json()).toEqual({error:'invalid-link'});
    const none=await f.confirm(token,undefined,'');expect(none.statusCode).toBe(401);expect(none.json()).toEqual({error:'invalid-link'});
    f.advance(120000);const late=await f.confirm(token,undefined,bound,true);expect(late.statusCode).toBe(401);expect(late.json()).toEqual({error:'invalid-link'});await f.app.close();
  });
  it('refuses the retry once the first session is logged out',async()=>{
    const f=await fixture();await f.request();const token=f.mails[0]!.token;const bound=f.cookie();
    const first=await f.confirm(token,undefined,bound,true);const cookie=String(first.headers['set-cookie']).split(';')[0];
    expect((await f.app.inject({method:'POST',url:'/account/logout',headers:{cookie,origin,'x-csrf-token':first.json().csrfToken}})).statusCode).toBe(204);
    expect((await f.confirm(token,undefined,bound,true)).statusCode).toBe(401);await f.app.close();
  });
});
describe('941 last online and previous visit',()=>{
  const MIN=60_000;
  it.each(['link','code'])('sets last-online on sign-in by %s before any session load',async method=>{
    const f=await fixture({},()=> '123456');
    try {
      const touch=vi.spyOn(f.authStore,'touch');
      await f.request();
      const r=method==='link'?await f.confirm():await f.submitCode('123456');
      expect(r.statusCode).toBe(200);
      expect(touch).toHaveBeenCalledExactlyOnceWith(r.json().accountId,f.now());
      await expect(touch.mock.results[0]!.value).resolves.toEqual({lastOnline:f.now(),previousVisit:null});
    } finally {await f.app.close();}
  });
  it('heartbeat leaves the idle deadline unchanged while session loads still refresh it',async()=>{
    const f=await fixture({AUTH_IDLE_MS:'100',AUTH_ABSOLUTE_MS:'1000'});
    try {
      const s=await f.login();
      const beat=()=>f.app.inject({method:'POST',url:'/account/heartbeat',headers:{cookie:s.cookie,origin,'x-csrf-token':s.csrfToken}});
      f.advance(90);expect((await beat()).statusCode).toBe(204);
      f.advance(10);expect((await beat()).statusCode).toBe(401);
      const active=await f.login();
      const read=()=>f.app.inject({url:'/account',headers:{cookie:active.cookie}});
      f.advance(90);expect((await read()).statusCode).toBe(200);
      f.advance(90);expect((await read()).statusCode).toBe(200);
    } finally {await f.app.close();}
  });
  it('sets last-online at sign-in, keeps previous-visit across reloads, and hands it only to its own account',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'20'});
    const first=await f.login();expect(first.response.json().previousVisit).toBeUndefined();
    // A reload inside the visit: no previous-visit.
    f.advance(10*MIN);
    const firstVisit=f.now();
    expect((await f.app.inject({url:'/account',headers:{cookie:first.cookie}})).json().previousVisit).toBeUndefined();
    // A load after a gap of 30 minutes or more: the old last-online becomes previous-visit.
    f.advance(40*MIN);
    const firstLastOnline=f.now();
    const me=await f.app.inject({url:'/account',headers:{cookie:first.cookie}});
    expect(me.statusCode).toBe(200);expect(me.json().previousVisit).toBe(new Date(firstVisit).toISOString());
    // The same visit again: unchanged.
    f.advance(MIN);expect((await f.app.inject({url:'/account',headers:{cookie:first.cookie}})).json().previousVisit).toBe(new Date(firstVisit).toISOString());
    await f.request(undefined,'other@example.com');const other=await f.confirm();
    expect(other.statusCode).toBe(200);const otherVisit=f.now();
    expect(other.json().accountId).not.toBe(first.accountId);
    const otherCookie=String(other.headers['set-cookie']).split(';')[0]!;
    const foreign=await f.app.inject({url:'/account?accountId='+first.accountId,headers:{cookie:otherCookie}});
    expect(foreign.statusCode).toBe(200);
    expect(foreign.json()).toMatchObject({accountId:other.json().accountId});
    expect(foreign.json().previousVisit).toBeUndefined();expect(foreign.json().lastOnline).toBeUndefined();
    // Once both accounts have a previous visit, neither query parameter can select the other's value.
    f.advance(30*MIN);
    const otherReturn=await f.app.inject({url:'/account?accountId='+first.accountId,headers:{cookie:otherCookie}});
    expect(otherReturn.statusCode).toBe(200);
    expect(otherReturn.json()).toMatchObject({accountId:other.json().accountId,previousVisit:new Date(otherVisit).toISOString()});
    const firstReturn=await f.app.inject({url:'/account?accountId='+other.json().accountId,headers:{cookie:first.cookie}});
    expect(firstReturn.statusCode).toBe(200);
    expect(firstReturn.json()).toMatchObject({accountId:first.accountId,previousVisit:new Date(firstLastOnline).toISOString()});
    await f.app.close();
  });
  it('heartbeat needs a session and the csrf token, answers 204 and writes at most once per 5 minutes',async()=>{
    const f=await fixture({AUTH_REQUESTS_PER_ADDRESS:'20'});
    expect((await f.app.inject({method:'POST',url:'/account/heartbeat',headers:{origin}})).statusCode).toBe(401);
    const touch=vi.spyOn(f.authStore,'touch');
    const s=await f.login();const signedInAt=f.now();
    expect((await f.app.inject({method:'POST',url:'/account/heartbeat',headers:{cookie:s.cookie,origin}})).statusCode).toBe(403);
    const beat=()=>f.app.inject({method:'POST',url:'/account/heartbeat',headers:{cookie:s.cookie,origin,'x-csrf-token':s.csrfToken}});
    touch.mockClear();
    f.advance(2*MIN);expect((await beat()).statusCode).toBe(204);
    expect(touch).toHaveBeenCalledExactlyOnceWith(s.accountId,f.now());
    await expect(touch.mock.results[0]!.value).resolves.toEqual({lastOnline:signedInAt,previousVisit:null});
    touch.mockClear();
    f.advance(4*MIN);expect((await beat()).statusCode).toBe(204);
    expect(touch).toHaveBeenCalledExactlyOnceWith(s.accountId,f.now());
    await expect(touch.mock.results[0]!.value).resolves.toEqual({lastOnline:f.now(),previousVisit:null});
    await f.app.close();
  });
});

describe('login email catalogue language', () => {
  it.each([
    ['de', 'de'], ['en', 'en'], ['de-AT', 'de'],
    ['es', 'es'], ['it', 'it'], ['pl', 'pl'], ['fr', 'fr'], ['tr', 'tr'], ['da', 'da'], ['es-MX', 'es'], ['sv', 'en'],
    ['unknown', 'en'], [42, 'en'], ['de-' + 'x'.repeat(65), 'en'],
  ])('uses the first public catalogue language for %s', async (lang, expected) => {
    const f = await fixture();
    try {
      const response = await f.app.inject({ method: 'POST', url: '/account/login', headers: { origin }, payload: { email: 'player@example.com', lang } });
      expect(response.statusCode).toBe(202);
      expect(f.mails[0]?.lang).toBe(expected);
    } finally { await f.app.close(); }
  });
  it('leaves a legacy request without a language to the mailer fallback (2031)', async () => {
    const f = await fixture();
    try {
      const response = await f.app.inject({ method: 'POST', url: '/account/login', headers: { origin }, payload: { email: 'player@example.com' } });
      expect(response.statusCode).toBe(202);
      expect(f.mails[0]).toBeDefined();
      expect(f.mails[0]?.lang).toBeUndefined();
    } finally { await f.app.close(); }
  });
});
describe('2475 account bodies refuse unknown top-level keys',()=>{
  it('answers login, confirm and code with their own 400, sends no mail and keeps the grant usable',async()=>{
    const f=await fixture();
    try {
      const login=await f.app.inject({method:'POST',url:'/account/login',headers:{origin},payload:{email:'player@example.com',lang:'en',extra:1}});
      expect(login.statusCode).toBe(400);expect(login.json()).toEqual({error:'email'});expect(f.mails).toHaveLength(0);
      await f.request();
      const {token,code}=f.mails.at(-1)!;const cookie=f.cookie();
      // A client never names itself admin: the key is refused, not ignored.
      const confirm=await f.app.inject({method:'POST',url:'/account/confirm',headers:{origin,'x-wobble-confirm':'1',cookie},payload:{token,isAdmin:true}});
      expect(confirm.statusCode).toBe(400);expect(confirm.json()).toEqual({error:'token'});
      const byCode=await f.app.inject({method:'POST',url:'/account/login/code',headers:{origin,cookie},payload:{code,extra:1}});
      expect(byCode.statusCode).toBe(400);expect(byCode.json()).toEqual({error:'code'});
      const ok=await f.confirm();expect(ok.statusCode).toBe(200);expect(ok.json().isAdmin).toBe(false);
    } finally { await f.app.close(); }
  });
});
