import { describe, expect, it, vi } from 'vitest';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { createEconomyService, OFF_TRUST_MS, OFFLINE_RETRY_MS } from '../../../src/app/economy-service';
import { economyApi, economyRig, fetchVia, type Held } from './economy-rig';

const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
const rateLimited = (async () => new Response('{"error":"rate-limit"}', { status: 429, headers: { 'content-type': 'application/json', 'Retry-After': '60' } })) as typeof fetch;

/**
 * #2531: a device whose economy cache holds a `live: false` answer of an earlier page load (`accounts[id] = {}`), on a server
 * whose economy is live now. `answers` decides each economy read in turn: `fail` is the 429 of the per-IP cap, `pass` the server.
 */
async function oldOffCache(opts: { offAt?: number; answers: ('fail' | 'pass')[]; now?: number }) {
  const r = await economyRig({ economyLive: true });
  const a: Held = await r.account('old-off', 'p1');
  const kv = memory();
  kv.set('bv.economy.v1', JSON.stringify({ version: 1, accounts: { [a.id]: {} }, ...(opts.offAt === undefined ? {} : { offAt: { [a.id]: opts.offAt } }) }));
  const pass = fetchVia(r.app, a), answers = [...opts.answers];
  const f = ((url: string | URL | Request, init?: RequestInit) => (answers.shift() === 'pass' ? pass(url, init) : rateLimited(url, init))) as typeof fetch;
  const timers: { ms: number; fn: () => void }[] = [], changes = { n: 0 };
  const service = createEconomyService({
    kv, api: economyApi(f, a), online: () => true, newRequestId: () => 'req', now: () => opts.now ?? 1_000_000_000,
    session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }), changed: () => { changes.n++; }, pending: () => 0,
    schedule: (ms, fn) => { timers.push({ ms, fn }); },
  });
  return { service, timers, changes, kv, a };
}

describe('#2531 an old live: false economy cache plus a failed read', () => {
  it('AC-1/AC-2: a cache from an earlier page load and a 429 keep the device guarded, arm a retry, and a later read gives live without a reload', async () => {
    const { service, timers, changes } = await oldOffCache({ answers: ['fail', 'pass'] });
    await service.refresh('p1');
    // Today: `local`, the device pays and claims by itself although the server owns the economy.
    expect(service.guarded('p1'), 'expected no local gold, XP or claims after the failed read').toBe(true);
    expect(service.mode('p1')).toBe('offline');
    expect(await service.command({ kind: 'shop', profileId: 'p1', itemId: 'cap:rot' })).toEqual({ kind: 'offline' });
    // The indicator of #2520: shown after a failed read.
    expect(service.offline()).toBe(true);
    expect(timers.map(t => t.ms), 'expected one retry armed').toEqual([OFFLINE_RETRY_MS[0]]);
    const before = changes.n;
    timers.shift()!.fn();
    await vi.waitFor(() => { expect(service.mode('p1')).toBe('live'); });
    expect(service.live('p1')).toBe(true);
    expect(service.offline()).toBe(false);
    expect(changes.n, 'expected the live answer to re-render').toBeGreaterThan(before);
  });

  it('AC-2: a stamped live: false answer older than the trust window counts like no answer', async () => {
    const now = 1_000_000_000;
    const { service, timers } = await oldOffCache({ offAt: now - OFF_TRUST_MS, now, answers: ['fail'] });
    await service.refresh('p1');
    expect(service.guarded('p1')).toBe(true);
    expect(service.mode('p1')).toBe('offline');
    expect(timers).toHaveLength(1);
  });

  it('AC-2: repeated 429s back off instead of asking again every 5 s', async () => {
    const { service, timers } = await oldOffCache({ answers: ['fail', 'fail', 'fail'] });
    await service.refresh('p1');
    for (let i = 0; i < 2; i++) { timers.shift()!.fn(); await vi.waitFor(() => { expect(timers).toHaveLength(1); }); }
    expect(timers.map(t => t.ms)).toEqual([OFFLINE_RETRY_MS[2]]);
  });

  it('AC-1: before the first read of this page load answers, the device waits; no indicator while it is pending', async () => {
    const { service } = await oldOffCache({ answers: [] });
    expect(service.guarded('p1')).toBe(true);
    expect(service.mode('p1')).toBe('offline');
    expect(service.offline(), 'expected no indicator while the first read is pending').toBe(false);
  });

  it('AC-3: a fresh live: false answer is still trusted on a failed read: local, no retry', async () => {
    const now = 1_000_000_000;
    const { service, timers } = await oldOffCache({ offAt: now - OFF_TRUST_MS + 1, now, answers: ['fail'] });
    await service.refresh('p1');
    expect(service.guarded('p1')).toBe(false);
    expect(service.mode('p1')).toBe('local');
    expect(service.offline()).toBe(false);
    expect(timers).toEqual([]);
  });

  it('AC-3: a live: false answer of this page load stays trusted past the window', async () => {
    let now = 1_000_000_000;
    const r = await economyRig({ economyLive: false, matches: false });
    const a = await r.account('off-now', 'p1');
    const kv = memory();
    const service = createEconomyService({
      kv, api: economyApi(fetchVia(r.app, a), a), online: () => true, newRequestId: () => 'req', now: () => now,
      session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }), changed: () => undefined, pending: () => 0,
    });
    await service.refresh('p1');
    expect(service.mode('p1')).toBe('local');
    expect(JSON.parse(kv.get('bv.economy.v1')!)).toEqual({ version: 1, accounts: { [a.id]: {} }, offAt: { [a.id]: now } });
    now += 10 * OFF_TRUST_MS;
    expect(service.mode('p1')).toBe('local');
  });
});
