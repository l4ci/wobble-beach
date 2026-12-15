import { memoryWorld } from '../src/memory-world';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './test-app';
import { memoryVisitStore, type VisitStore } from '../src/visit-store';
import { loadAuthPolicy } from '../src/auth-config';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const apps: FastifyInstance[]=[];
afterEach(async()=>{await Promise.all(apps.splice(0).map(app=>app.close()));});
async function fixture(visits?: VisitStore, sessionLimit = '100') {
  let time=Date.UTC(2026,10,3);let ready=true;
  const { store, auth } = memoryWorld();
  const policy=loadAuthPolicy({AUTH_SESSION_PER_IP:'100',AUTH_SESSION_PER_SESSION:sessionLimit});
  const build=async()=>{const app=await testApp({store,newSecret:()=> 'unused',cloudReady:()=>ready,visits: visits ? { store: visits } : undefined,now:()=>time,auth:{store:auth,policy}});apps.push(app);return app;};
  const app=await build();
  async function login(email:string,admin=false) {
    const token=email+':link';const secret=email+':session';
    await auth.issue({hash:token,email,accountId:null,expiresAt:time+10000,requestHash:'r'},time);
    const account=(await auth.redeem(token,{hash:hash(secret),csrfHash:'csrf',now:time,idleMs:1000,absoluteMs:2000,requestHash:'r'}))!;
    if(admin) {
      await auth.setRole(account.accountId,true);
      await auth.issue({hash:token,email,accountId:account.accountId,expiresAt:time+10000,requestHash:'r'},time);
      await auth.redeem(token,{hash:hash(secret),csrfHash:'csrf',now:time,idleMs:1000,absoluteMs:2000,requestHash:'r'});
    }
    return {cookie:`wobble_session=${secret}`,accountId:account.accountId};
  }
  return {app,store,auth,login,build,now:()=>time,advance:(n:number)=>{time+=n;},ready:(value:boolean)=>{ready=value;}};
}
describe('224 authorized aggregates',()=>{
  it('serves aggregate counts only to a live admin, without caching private responses',async()=>{
    const f=await fixture();const admin=await f.login('admin@example.com',true);
    await f.login('player@example.com');await f.store.createDevice('guest');
    await f.auth.issue({hash:'pending',email:'pending@example.com',accountId:null,expiresAt:f.now()+10000,requestHash:'r'},f.now());
    const r=await f.app.inject({url:'/admin/stats',headers:{cookie:admin.cookie}});
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toMatchObject({asOf:new Date(f.now()).toISOString(),accounts:{total:2,new7Days:2,new30Days:2},devices:{guests:1},storage:{databaseBytes:null,documents:0,tombstones:0}});
    expect(r.body).not.toMatch(/example.com|accountId|deviceId|csrf|secret|127.0.0.1/);
    expect((await f.app.inject({url:'/admin/stats'})).statusCode).toBe(401);
  });
  it('denies forged roles, device-only access, expired and revoked sessions',async()=>{
    const f=await fixture();const user=await f.login('player@example.com');
    for(const headers of [{},{'x-admin':'true'},{authorization:'Bearer guest'},{cookie:user.cookie,'x-admin':'true'}]) {
      const r=await f.app.inject({url:'/admin/stats?isAdmin=true',headers});
      expect(r.statusCode).toBe(headers.cookie?403:401);expect(r.body).not.toContain('accounts');
    }
    const admin=await f.login('admin@example.com',true);
    expect((await f.app.inject({url:'/admin/stats',headers:{cookie:admin.cookie}})).statusCode).toBe(200);
    await f.auth.setRole(admin.accountId,false);
    expect((await f.app.inject({url:'/admin/stats',headers:{cookie:admin.cookie}})).statusCode).toBe(401);
    const expired=await f.login('expired@example.com',true);f.advance(2000);
    expect((await f.app.inject({url:'/admin/stats',headers:{cookie:expired.cookie}})).statusCode).toBe(401);
  });
  it('fails closed when deletion journal readiness is unavailable',async()=>{
    const f=await fixture();const admin=await f.login('admin@example.com',true);f.ready(false);
    expect((await f.app.inject({url:'/admin/stats',headers:{cookie:admin.cookie}})).statusCode).toBe(503);
  });
});

it('949 returns current visitors and rolling visit/event totals through the guarded stats route', async () => {
  const visits = memoryVisitStore(), f = await fixture(visits), admin = await f.login('admin@example.com', true);
  await visits.persist({
    visits: [{ id: 'live', startedAt: f.now(), referrerHost: 'search.example', landingPath: '/' }], seen: [],
    events: [{ visitId: 'live', seq: 1, at: f.now(), kind: 'match-start', mode: 'solo' }],
  });
  const response = await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } });
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  const tracking = response.json().tracking;
  console.info('949 numeric baseline/branch measurement', JSON.stringify({ liveSections: tracking?.live ? 1 : 0, windowSeconds: tracking?.live?.windowSeconds ?? null, rollingDays: tracking?.periods?.map((p: { days: number }) => p.days) ?? [] }));
  expect(tracking).toMatchObject({
    coverage: 'recorded', live: { windowSeconds: 60, visitors: 1, matches: { total: 1, solo: 1, tournament: 0, online: 0 } },
    periods: [
      { days: 7, visits: 1, referrers: [{ host: 'search.example', visits: 1 }], matches: { solo: 1 }, registrations: 1 },
      { days: 30, visits: 1, matches: { solo: 1 }, registrations: 1 },
    ],
  });
});

it('949 keeps tracking unavailable distinct from zero while retaining the other aggregates', async () => {
  const f = await fixture({ ...memoryVisitStore(), stats: async () => { throw new Error('unavailable'); } });
  const admin = await f.login('admin@example.com', true);
  const response = await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ accounts: { total: 1 }, tracking: { coverage: 'unavailable' } });
  expect(response.json().tracking).not.toHaveProperty('live');
  const user = await f.login('player@example.com');
  expect((await f.app.inject({ url: '/admin/stats', headers: { cookie: user.cookie } })).statusCode).toBe(403);
});
it('949 keeps admin reads under the strict limit independently of passive account reads', async () => {
  const f = await fixture(undefined, '2'), admin = await f.login('admin@example.com', true);
  expect((await f.app.inject({ url: '/account', headers: { cookie: admin.cookie } })).statusCode).toBe(200);
  expect((await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } })).statusCode).toBe(200);
  expect((await f.app.inject({ url: '/admin/accounts', headers: { cookie: admin.cookie } })).statusCode).toBe(200);
  const limited = await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } });
  expect(limited.statusCode).toBe(429);
  expect(limited.headers['cache-control']).toBe('no-store');
  expect(limited.body).not.toContain('tracking');
  expect((await f.app.inject({ url: '/account', headers: { cookie: admin.cookie } })).statusCode).toBe(200);
});

it('995 lists UUIDs and last-online in bounded cursor pages without changing aggregate privacy', async () => {
  const f = await fixture(), admin = await f.login('admin@example.com', true);
  const expected: Array<{ accountId: string; lastOnlineAt: string | null; deviceCount: number }> = [{ accountId: admin.accountId, lastOnlineAt: null, deviceCount: 0 }];
  for (let i = 0; i < 52; i++) {
    const a = await f.login(`player${i}@example.com`);
    const at = i < 3 ? null : f.now() - Math.floor(i / 3) * 1000;
    if (at !== null) await f.auth.touch(a.accountId, at);
    expected.push({ accountId: a.accountId, lastOnlineAt: at === null ? null : new Date(at).toISOString(), deviceCount: 0 });
  }
  await f.auth.issue({ hash: 'pending', email: 'pending@example.com', accountId: null, expiresAt: f.now() + 1000, requestHash: 'r' }, f.now());
  expected.sort((a, b) => a.lastOnlineAt === b.lastOnlineAt ? a.accountId.localeCompare(b.accountId) : a.lastOnlineAt === null ? 1 : b.lastOnlineAt === null ? -1 : b.lastOnlineAt.localeCompare(a.lastOnlineAt));
  const first = await f.app.inject({ url: '/admin/accounts', headers: { cookie: admin.cookie } });
  console.info('995 page-size measurement', JSON.stringify({ status: first.statusCode, rows: first.json().accounts?.length ?? 0 }));
  expect(first.statusCode).toBe(200);
  expect(first.headers['cache-control']).toBe('no-store');
  expect(first.json()).toMatchObject({ asOf: new Date(f.now()).toISOString(), accounts: expected.slice(0, 50) });
  expect(first.json().accounts).toHaveLength(50);
  expect(first.json().nextCursor).toEqual(expect.any(String));
  const second = await f.app.inject({ url: `/admin/accounts?cursor=${encodeURIComponent(first.json().nextCursor)}`, headers: { cookie: admin.cookie } });
  expect(second.statusCode).toBe(200);
  expect(second.json().accounts).toEqual(expected.slice(50));
  expect(second.json().nextCursor).toBeNull();
  expect(first.body + second.body).not.toMatch(/example.com|email|csrf|previousVisit|isAdmin/);
  expect((await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } })).body).not.toMatch(/accountId|lastOnlineAt/);
});

it('995 applies live admin checks, readiness and shared auth limits to every page', async () => {
  const f = await fixture(), user = await f.login('player@example.com'), admin = await f.login('admin@example.com', true);
  expect((await f.app.inject('/admin/accounts')).statusCode).toBe(401);
  expect((await f.app.inject({ url: '/admin/accounts', headers: { cookie: user.cookie } })).statusCode).toBe(403);
  for (const cursor of ['', 'garbage', 'unknown,not-a-uuid', '2026-02-30T00:00:00.000Z,00000000-0000-4000-8000-000000000000']) {
    const bad = await f.app.inject({ url: `/admin/accounts?cursor=${encodeURIComponent(cursor)}`, headers: { cookie: admin.cookie } });
    expect(bad.statusCode).toBe(400); expect(bad.headers['cache-control']).toBe('no-store');
  }
  f.ready(false);
  expect((await f.app.inject({ url: '/admin/accounts', headers: { cookie: admin.cookie } })).statusCode).toBe(503);
  f.ready(true); await f.auth.setRole(admin.accountId, false);
  expect((await f.app.inject({ url: '/admin/accounts', headers: { cookie: admin.cookie } })).statusCode).toBe(401);
  const limited = await fixture(undefined, '2'), a = await limited.login('admin@example.com', true);
  await limited.app.inject({ url: '/admin/stats', headers: { cookie: a.cookie } });
  expect((await limited.app.inject({ url: '/admin/accounts', headers: { cookie: a.cookie } })).statusCode).toBe(200);
  expect((await limited.app.inject({ url: '/admin/accounts', headers: { cookie: a.cookie } })).statusCode).toBe(429);
});

import { ADMIN_BOT_MIN_MATCHES } from '@wobble/shared';
import { accountHarness } from './account-saves-contract';
import { NOW, seedBotMatches, sortedBotDays } from './admin-store-contract';
describe('2159 bot matches per UTC day, personality and level', () => {
  it('serves counts of verified bot tickets only, with no ids', async () => {
    const f = await fixture(); f.advance(NOW - f.now());
    const expected = await seedBotMatches(await accountHarness(f.store, f.auth));
    const admin = await f.login('admin@example.com', true);
    const r = await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toHaveProperty('bots');
    const bots = r.json().bots;
    expect({ ...bots, days: sortedBotDays(bots.days) }).toEqual({ window: 'utc-days', minMatches: ADMIN_BOT_MIN_MATCHES, days: expected });
    expect(JSON.stringify(bots)).not.toMatch(/wall-win|career|event|sunny|"pa"|accountId|profileId|ticketId/);
    expect(r.json().growth.days).toHaveLength(30);
  });
  it('omits only the bot section when its read fails', async () => {
    const f = await fixture(), admin = await f.login('admin@example.com', true);
    f.store.admin.botMatchesPerDay = async () => { throw new Error('unavailable'); };
    const r = await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).not.toHaveProperty('bots');
    expect(r.json()).toMatchObject({ accounts: { total: 1 }, growth: { window: 'utc-days' } });
  });
});

it('2374 exposes published account names only to a confirmed admin without private payloads', async () => {
  const f = await fixture(), admin = await f.login('admin@example.com', true), user = await f.login('player@example.com');
  const proof = { accountId: user.accountId, sessionHash: hash('player@example.com:session'), now: f.now };
  const device = await f.store.createDevice('player-device');
  await f.store.boardEntries.publish(proof, device, { profileId: 'published', name: 'Published Ada', country: 'DE', chosen: false });
  const response = await f.app.inject({ url: '/admin/accounts', headers: { cookie: admin.cookie } });
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.json().accounts.find((a: { accountId: string }) => a.accountId === user.accountId)).toEqual({
    accountId: user.accountId, lastOnlineAt: null, deviceCount: 0, name: 'Published Ada', publicId: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/), hidden: false,
  });
  expect(response.body).not.toMatch(/email|example.com|deviceId|profileId|collection|csrf|sessionHash/);
  for (const cookie of [undefined, user.cookie]) {
    const denied = await f.app.inject({ url: '/admin/accounts', headers: cookie ? { cookie } : {} });
    expect(denied.statusCode).toBe(cookie ? 403 : 401);
    expect(denied.body).not.toContain('Published Ada');
  }
});

it('2488 counts a registration at first activation, with no client message, and agrees with new accounts', async () => {
  const DAY = 86_400_000, visits = memoryVisitStore(), f = await fixture(visits);
  // Every login path (link confirm and code) activates through `auth.store.redeem`, the one shared point used here.
  await f.login('early@example.com');
  f.advance(10 * DAY);
  await f.login('player@example.com'); await f.login('player@example.com'); // a second sign-in is no registration
  // A client `registered` event without an activation is visit context only, never a registration.
  await visits.persist({ visits: [{ id: 'v', startedAt: f.now(), referrerHost: null, landingPath: '/' }], seen: [], events: [{ visitId: 'v', seq: 1, at: f.now(), kind: 'registered', mode: null }] });
  const admin = await f.login('admin@example.com', true);
  // A restart between the activation and any client message: a new app over the same stores, no `/visit` call at all.
  await f.app.close(); const app = await f.build();
  const body = (await app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } })).json();
  const period = (days: number) => body.tracking.periods.find((p: { days: number }) => p.days === days).registrations;
  console.info('2488 measurement', JSON.stringify({ new7Days: body.accounts.new7Days, registrations7: period(7), new30Days: body.accounts.new30Days, registrations30: period(30) }));
  expect(body.accounts).toMatchObject({ new7Days: 2, new30Days: 3 });
  expect([period(7), period(30)]).toEqual([2, 3]);
  expect(body.tracking.daily.days.map((d: { registrations: number }) => d.registrations)).toEqual(body.growth.days.map((d: { accounts: number }) => d.accounts));
});
