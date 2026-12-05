import { afterEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_VERSION } from '@wobble/shared/match';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { readEconomyCommands } from '../../../src/storage/account-economy';
import { KEYS } from '../../../src/storage/keys';
import { createEconomyService } from '../../../src/app/economy-service';
import { economyApi, economyRig, fetchVia, oldBundle, type Held } from './economy-rig';

// #1346 slice 4: the shop and claim commands of a live profile. The server books; the client only asks, once per request id.
const CAP = 'cap:rot', CAP_PRICE = 60, WITCH = 'witchhat';
const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
afterEach(() => { vi.useRealTimers(); });

async function rig(gold = 100) {
  const r = await economyRig({ economyLive: true });
  const a: Held = await r.account('cmd', 'p1');
  await r.ledger.post(a.id, 'p1', () => ({
    result: undefined, entries: [{ ticketId: 'fund', accountId: a.id, profileId: 'p1', source: 'level', gold, xp: 0, economyVersion: 0, bookedAt: 1 }],
    balance: { gold, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 },
  }));
  return { r, a };
}
function serviceOf(r: Awaited<ReturnType<typeof economyRig>>, a: Held, over: { fail?: (url: string, method: string) => 'before' | 'after' | null; fetch?: typeof fetch; online?: () => boolean; kv?: KeyValueStore; oldBundle?: boolean; ids?: string[] } = {}) {
  const kv = over.kv ?? memory(), changes = { n: 0 }, ids = over.ids ?? ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
  let n = 0;
  const plain = over.fetch ?? fetchVia(r.app, a, { fail: over.fail }), f = over.oldBundle ? oldBundle(plain) : plain;
  const service = createEconomyService({
    kv, api: economyApi(f, a), online: over.online ?? (() => true), newRequestId: () => ids[n++] ?? `x${n}`,
    session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }), changed: () => { changes.n++; }, pending: () => 0,
  });
  return { service, kv, changes };
}
const shop = (itemId = CAP) => ({ kind: 'shop' as const, profileId: 'p1', itemId });
const purchases = async (r: Awaited<ReturnType<typeof economyRig>>, a: Held) => (await r.ledgerRows(a)).filter(e => e.source === 'purchase');

describe('economy command: shop', () => {
  it('stores the request id before the request is sent', async () => {
    const { r, a } = await rig();
    const kv = memory(), seen: string[] = [];
    const base = fetchVia(r.app, a);
    const f: typeof fetch = (u, init) => {
      if (init?.method === 'POST') seen.push(...readEconomyCommands(kv).entries.map(e => e.requestId));
      return base(u, init);
    };
    const { service } = serviceOf(r, a, { kv, fetch: f });
    await service.refresh('p1');
    const res = await service.command(shop());
    expect(res.kind).toBe('ok');
    expect(seen, 'expected the request id in the store while the POST ran').toEqual(['r1']);
    expect(readEconomyCommands(kv).entries, 'expected the entry gone after the booking').toEqual([]);
  });

  it('sends nothing when the request id cannot be stored', async () => {
    const { r, a } = await rig();
    const kv = memory(), posts: string[] = [];
    const base = fetchVia(r.app, a);
    const f: typeof fetch = (u, init) => { if (init?.method === 'POST') posts.push(String(u)); return base(u, init); };
    // Only the command store is full: the economy read before it is cached, so the profile is live and no longer waits for it.
    const { service } = serviceOf(r, a, { fetch: f, kv: { ...kv, set: (k, v) => { if (k === KEYS.economyCommands) throw new Error('full'); kv.set(k, v); } } });
    await service.refresh('p1');
    expect(await service.command(shop())).toEqual({ kind: 'failed' });
    expect(posts).toEqual([]);
  });

  it('a reply lost after the server booked: offline, and the retry reuses the request id and books once', async () => {
    const { r, a } = await rig();
    let lose = true;
    const { service, kv } = serviceOf(r, a, { fail: (_u, m) => (lose && m === 'POST' ? 'after' : null) });
    await service.refresh('p1');
    expect(await service.command(shop())).toEqual({ kind: 'offline' });
    expect(service.offline()).toBe(true);
    expect(service.mode('p1')).toBe('offline');
    expect(readEconomyCommands(kv).entries.map(e => e.requestId)).toEqual(['r1']);
    expect(await purchases(r, a)).toHaveLength(1);
    lose = false;
    await service.refresh('p1');
    expect(service.offline(), 'expected a good read to clear offline').toBe(false);
    const again = await service.command(shop());
    expect(again).toMatchObject({ kind: 'ok', reply: { requestId: 'r1', itemId: CAP } });
    expect(await purchases(r, a)).toHaveLength(1);
    expect(service.view('p1')).toMatchObject({ gold: 100 - CAP_PRICE, owned: [CAP] });
  });

  it.each([
    ['stale-quote', { oldBundle: true }, shop(), { kind: 'refused', error: 'stale-quote', version: CATALOGUE_VERSION }],
    ['short', {}, shop('spacesuit'), { kind: 'refused', error: 'short', missing: 340 }],
    ['out-of-season', {}, shop(WITCH), { kind: 'refused', error: 'out-of-season' }],
  ] as const)('refusal %s', async (_n, over, cmd, expected) => {
    const { r, a } = await rig();
    const { service, kv } = serviceOf(r, a, over);
    await service.refresh('p1');
    expect(await service.command(cmd)).toEqual(expected);
    expect(readEconomyCommands(kv).entries, 'expected a refused command not kept').toEqual([]);
    expect(await purchases(r, a)).toHaveLength(0);
  });

  it('a reloaded client uses the new catalogue after a stale refusal of the old bundle and books once', async () => {
    const { r, a } = await rig();
    const kv = memory();
    const old = serviceOf(r, a, { kv, oldBundle: true, ids: ['old-quote'] });
    await old.service.refresh('p1');
    expect(await old.service.command(shop('roundeyes:blau'))).toEqual({ kind: 'refused', error: 'stale-quote', version: CATALOGUE_VERSION });
    expect(await purchases(r, a)).toHaveLength(0);
    expect(old.service.view('p1')).toMatchObject({ gold: 100, owned: [] });
    // A reload constructs the service from the updated bundle, retaining the account's cache.
    const fresh = serviceOf(r, a, { kv, ids: ['new-quote', 'repeat'] });
    await fresh.service.refresh('p1');
    expect(await fresh.service.command(shop('roundeyes:blau'))).toMatchObject({ kind: 'ok', reply: { price: 20 } });
    expect(fresh.service.view('p1')).toMatchObject({ gold: 80, owned: ['roundeyes:blau'] });
    expect(await fresh.service.command(shop('roundeyes:blau'))).toEqual({ kind: 'refused', error: 'owned' });
    expect(await purchases(r, a)).toHaveLength(1);
    expect(fresh.service.view('p1')).toMatchObject({ gold: 80, owned: ['roundeyes:blau'] });
  });

  it('refusal owned: a second purchase of the item', async () => {
    const { r, a } = await rig();
    const { service } = serviceOf(r, a);
    await service.refresh('p1');
    expect((await service.command(shop())).kind).toBe('ok');
    expect(await service.command(shop())).toEqual({ kind: 'refused', error: 'owned' });
  });

  it('a second command of the profile while one is in flight is busy and sends nothing', async () => {
    const { r, a } = await rig();
    const { service } = serviceOf(r, a);
    await service.refresh('p1');
    const first = service.command(shop());
    expect(service.busy('p1')).toBe(true);
    expect(await service.command(shop('headband:rot'))).toEqual({ kind: 'busy' });
    await first;
    expect(service.busy('p1')).toBe(false);
    expect(await purchases(r, a)).toHaveLength(1);
  });
});

describe('economy command: offline', () => {
  it('online() false: nothing is sent, mode is offline', async () => {
    const { r, a } = await rig();
    let online = true;
    const posts: string[] = [];
    const base = fetchVia(r.app, a);
    const f: typeof fetch = (u, init) => { posts.push(`${init?.method ?? 'GET'} ${String(u)}`); return base(u, init); };
    const { service } = serviceOf(r, a, { fetch: f, online: () => online });
    await service.refresh('p1');
    posts.length = 0;
    online = false;
    expect(service.mode('p1')).toBe('offline');
    expect(await service.command(shop())).toEqual({ kind: 'offline' });
    expect(posts).toEqual([]);
    online = true;
    expect(service.mode('p1')).toBe('live');
  });

  it('a network error on a read: offline until the next good read', async () => {
    const { r, a } = await rig();
    let down = false;
    const { service, changes } = serviceOf(r, a, { fail: () => (down ? 'before' : null) });
    await service.refresh('p1');
    const n = changes.n;
    down = true;
    await service.refresh('p1');
    expect(service.mode('p1')).toBe('offline');
    expect(changes.n, 'expected the flip to be announced').toBe(n + 1);
    down = false;
    await service.refresh('p1');
    expect(service.mode('p1')).toBe('live');
    expect(changes.n).toBe(n + 2);
  });

  it('a request that hangs past 10 s counts as offline', async () => {
    const { r, a } = await rig();
    const { service, kv } = serviceOf(r, a);
    await service.refresh('p1');
    vi.useFakeTimers();
    const hang = serviceOf(r, a, { kv, fetch: (() => new Promise<Response>(() => undefined)) as typeof fetch });
    const pending = hang.service.command(shop());
    await vi.advanceTimersByTimeAsync(10_001);
    expect(await pending).toEqual({ kind: 'offline' });
    expect(hang.service.mode('p1')).toBe('offline');
  });

  it('local mode without a cache entry', async () => {
    const r = await economyRig({ economyLive: false });
    const a = await r.account('dark', 'p1');
    const { service } = serviceOf(r, a);
    await service.refresh('p1');
    expect(service.mode('p1')).toBe('local');
  });
});

describe('1533 the offline retry', () => {
  it('error on A, switch to B, server back: the timer reads B', async () => {
    const { r, a } = await rig();
    let down = true;
    const reads: string[] = [], timers: (() => void)[] = [];
    const base = fetchVia(r.app, a, { fail: () => (down ? 'before' : null) });
    const f: typeof fetch = (u, init) => { reads.push(String(u)); return base(u, init); };
    const service = createEconomyService({
      kv: memory(), api: economyApi(f, a), online: () => true, newRequestId: () => 'r', schedule: (_ms, fn) => { timers.push(fn); },
      session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }), changed: () => {}, pending: () => 0,
    });
    await service.refresh('p1');
    await service.refresh('p2');
    expect(timers).toHaveLength(1);
    down = false; reads.length = 0;
    for (const t of timers.splice(0)) t();
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    expect(reads[0], 'expected the timer to read B').toMatch(/\/p2$/);
  });
});
