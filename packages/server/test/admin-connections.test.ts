import { isAdminConnections, type AdminConnections } from '@wobble/shared/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RELAY_BUDGET_BYTES } from '../src/config';
import { memoryConnectOutcomeStore } from '../src/connect-outcome-store';
import { createRelayAccess } from '../src/relay-access';
import { memoryRelayMonthStore } from '../src/relay-month-store';
import { adminFixture } from './admin-http';

const START = Date.UTC(2026, 11, 28, 10), DAY = 86_400_000;
const OWN = { urls: ['turn:relay.example:3478?transport=udp'], secret: 'a'.repeat(32) };
const CLOUDFLARE = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], secret: '', cloudflare: { keyId: 'test-key-id', keySecret: 'test-key-secret' } };
/** What the double of Cloudflare does: gives access, refuses, or never answers. */
let mode: 'ok' | 'refuse' | 'silent', given: number;
beforeEach(() => {
  mode = 'ok'; given = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => mode === 'silent' ? new Promise(() => {}) : Promise.resolve(mode === 'refuse' ? new Response(null, { status: 403 })
    : new Response(JSON.stringify({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: `opaque-${++given}`, credential: 'c' }] }), { status: 201 })));
  for (const level of ['info', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

type Extra = NonNullable<Parameters<typeof adminFixture>[1]>;
async function make(extra: Extra = {}) {
  const f = await adminFixture(START, extra), admin = await f.signIn('admin@example.test', true);
  const get = (cookie: string = admin.cookie) => f.app.inject({ method: 'GET', url: '/admin/connections', headers: cookie ? { cookie } : {} });
  /** The reply once `ready` accepts it: the relay asks Cloudflare and reads the month beside the requests. */
  const until = (ready: (body: AdminConnections) => boolean) => vi.waitFor(async () => { const body = (await get()).json<AdminConnections>(); if (!ready(body)) throw new Error(JSON.stringify(body)); return body; });
  return { ...f, get, until };
}

it('3007 gives an admin the relay, the month, the share and the failures as totals', async () => {
  const relayMonths = memoryRelayMonthStore(), store = memoryConnectOutcomeStore();
  await relayMonths.add(START, 123_400_000_000, RELAY_BUDGET_BYTES);
  for (const [path, count] of [['host', 5], ['srflx', 2], ['prflx', 1], ['relay', 2]] as const) for (let i = 0; i < count; i++) await store.record(START - i * DAY, 'success', path, 'lt1s');
  for (const [reason, count] of [['ice-failed', 1], ['timeout', 3], ['full', 1]] as const) for (let i = 0; i < count; i++) await store.record(START, 'failure', reason, i ? '3-10s' : 'ge30s');
  const { app, get, until } = await make({ turn: { ...CLOUDFLARE, fallback: OWN }, relayMonths, connectOutcomes: { store } });
  const body = await until(b => b.relay?.cloudflare === 'ok'), res = await get();
  expect([res.statusCode, res.headers['cache-control'], isAdminConnections(body)]).toEqual([200, 'no-store', true]);
  expect(body).toEqual({
    asOf: new Date(START).toISOString(),
    relay: { active: 'cloudflare', cloudflare: 'ok', ownSingles: 0, since: new Date(START).toISOString() },
    month: { bytes: 123_400_000_000, limit: RELAY_BUDGET_BYTES, resets: '2027-01-01' },
    outcomes: { days: 30, opened: 10, relayed: 2, minOpened: 100, failures: [{ reason: 'timeout', count: 3 }, { reason: 'full', count: 1 }, { reason: 'ice-failed', count: 1 }] },
  });
  await app.close();
});
it('3007 gives nothing to a player, a guest and a made-up session', async () => {
  const { app, get, signIn } = await make(), player = await signIn('player@example.test');
  for (const [cookie, status] of [[player.cookie, 403], ['', 401], ['wobble_session=made-up', 401]] as const) {
    const res = await get(cookie);
    expect([res.statusCode, /relay|month|outcomes/.test(res.body)]).toEqual([status, false]);
  }
  expect((await get()).statusCode).toBe(200);
  await app.close();
});
it('3007 says why our own relay has taken over: the limit of the month, or no access from Cloudflare', async () => {
  const relayMonths = memoryRelayMonthStore(); await relayMonths.add(START, RELAY_BUDGET_BYTES, RELAY_BUDGET_BYTES);
  const limit = await make({ turn: { ...CLOUDFLARE, fallback: OWN }, relayMonths });
  expect((await limit.until(b => b.relay?.cloudflare === 'used-up')).relay.active).toBe('own');
  await limit.app.close();
  mode = 'refuse';
  const refused = await make({ turn: { ...CLOUDFLARE, fallback: OWN } });
  expect((await refused.until(b => b.relay?.cloudflare === 'failing')).relay.active).toBe('own');
  await refused.app.close();
  // Without a relay of our own nobody takes over: Cloudflare stays the relay in use, and it is stopped.
  const alone = await make({ turn: CLOUDFLARE });
  expect((await alone.until(b => b.relay?.cloudflare === 'failing')).relay.active).toBe('cloudflare');
  await alone.app.close();
});
it('3007 names a missing Cloudflare key as such, since the server never asks without one', async () => {
  for (const key of [{ keyId: '', keySecret: 'test-key-secret' }, { keyId: 'test-key-id', keySecret: '' }]) {
    const turn = { ...CLOUDFLARE, cloudflare: key }, own = await make({ turn: { ...turn, fallback: OWN } }), alone = await make({ turn });
    const [taken, stopped] = [(await own.get()).json<AdminConnections>(), (await alone.get()).json<AdminConnections>()];
    expect([taken.relay, stopped.relay]).toMatchObject([{ active: 'own', cloudflare: 'no-key' }, { active: 'cloudflare', cloudflare: 'no-key' }]);
    expect([isAdminConnections(taken), isAdminConnections(stopped)]).toEqual([true, true]);
    await own.app.close(); await alone.app.close();
  }
  expect(fetch).not.toHaveBeenCalled();
});
it('3007 has no month without Cloudflare, but keeps one that was counted before the switch back', async () => {
  const none = await make(), own = await make({ turn: OWN }), relayMonths = memoryRelayMonthStore();
  expect((await none.get()).json()).toMatchObject({ relay: { active: null, cloudflare: null }, month: null, outcomes: { opened: 0, relayed: 0, failures: [] } });
  expect((await own.get()).json()).toMatchObject({ relay: { active: 'own', cloudflare: null }, month: null });
  await relayMonths.add(START, 5e9, RELAY_BUDGET_BYTES);
  const back = await make({ turn: OWN, relayMonths });
  expect((await back.get()).json()).toMatchObject({ relay: { active: 'own', cloudflare: null }, month: { bytes: 5e9 } });
  for (const f of [none, own, back]) await f.app.close();
});
it('3007 answers a failed read with an error, never with zeros', async () => {
  const { app, get } = await make({ connectOutcomes: { store: { ...memoryConnectOutcomeStore(), read: () => Promise.reject(new Error('down')) } } }), res = await get();
  expect([res.statusCode, res.json()]).toEqual([503, { error: 'connections-unavailable' }]);
  await app.close();
});
it('3007 counts the single requests our own relay served because Cloudflare had none ready', async () => {
  const relay = createRelayAccess({ ...CLOUDFLARE, fallback: OWN }, () => START);
  await vi.waitFor(() => { expect(relay.state()).toBe('ok'); });
  expect(relay.status().ownSingles).toBe(0);
  mode = 'silent';
  let own = 0;
  for (let i = 0; i < 12; i++) if (relay.issue(`10.0.0.${i}`, undefined, undefined, `${i}:host`)![0]!.urls[0] === OWN.urls[0]) own++;
  expect(own).toBeGreaterThan(0);
  expect(relay.status()).toEqual({ active: 'cloudflare', cloudflare: 'ok', ownSingles: own, since: START });
  // A takeover is not a single request.
  mode = 'refuse';
  const over = createRelayAccess({ ...CLOUDFLARE, fallback: OWN }, () => START);
  await vi.waitFor(() => { expect(over.state()).toBe('fallback'); });
  expect(over.issue('10.0.1.1', undefined, undefined, '1:host')![0]!.urls).toEqual(OWN.urls);
  expect(over.status().ownSingles).toBe(0);
});
