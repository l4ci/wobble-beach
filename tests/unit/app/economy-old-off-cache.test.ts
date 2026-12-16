import { describe, expect, it, vi } from 'vitest';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { createEconomyService, OFF_TRUST_MS, OFFLINE_RETRY_MS } from '../../../src/app/economy-service';
import { economyApi, economyRig, fetchVia, type Held } from './economy-rig';

const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
const refusal = (retryAfter: string | null) => (async () => new Response('{"error":"rate-limit"}', { status: 429, headers: { 'content-type': 'application/json', ...(retryAfter ? { 'Retry-After': retryAfter } : {}) } })) as typeof fetch;

/**
 * #2531: a device whose economy cache holds a `live: false` answer of an earlier page load (`accounts[id] = {}`), on a server
 * whose economy is live now. `answers` decides each economy read in turn: `fail` is the 429 of the per-IP cap, `pass` the server.
 */
async function oldOffCache(opts: { offAt?: number; answers: ('fail' | 'pass' | 'unauthorized' | { retryAfter: string })[]; now?: number; retryAfter?: string | null; noCache?: boolean }) {
  const r = await economyRig({ economyLive: true });
  const a: Held = await r.account('old-off', 'p1');
  const kv = memory();
  if (!opts.noCache) kv.set('bv.economy.v1', JSON.stringify({ version: 1, accounts: { [a.id]: {} }, ...(opts.offAt === undefined ? {} : { offAt: { [a.id]: opts.offAt } }) }));
  const pass = fetchVia(r.app, a), answers = [...opts.answers], fail = refusal(opts.retryAfter === undefined ? null : opts.retryAfter);
  const reads = { n: 0 }, requests: string[] = [];
  const f = ((url: string | URL | Request, init?: RequestInit) => {
    reads.n++;
    requests.push(`${init?.method ?? 'GET'} ${new URL(String(url)).pathname.replace(/^\/api/, '').replace(a.id, ':id')}`);
    const next = answers.shift();
    if (next === 'unauthorized') return Promise.resolve(new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } }));
    return next === 'pass' ? pass(url, init) : typeof next === 'object' ? refusal(next.retryAfter)(url, init) : fail(url, init);
  }) as typeof fetch;
  const timers: { ms: number; fn: () => void }[] = [], changes = { n: 0 }, clock = { now: opts.now ?? 1_000_000_000 };
  let session: { accountId: string; csrfToken: string } | null = { accountId: a.id, csrfToken: a.headers['x-csrf-token']! };
  const service = createEconomyService({
    kv, api: economyApi(f, a), online: () => true, newRequestId: () => 'req', now: () => clock.now,
    session: () => session, changed: () => { changes.n++; }, pending: () => 0,
    schedule: (ms, fn) => { timers.push({ ms, fn }); },
  });
  /** Runs the next timer at its time. */
  const fire = (): void => { const t = timers.shift()!; clock.now += t.ms; t.fn(); };
  return { service, timers, changes, kv, a, clock, fire, reads, requests, signIn(next: { accountId: string; csrfToken: string } | null) { session = next; } };
}

describe('#2531 an old live: false economy cache plus a failed read', () => {
  it('AC-1/AC-2: a cache from an earlier page load and a 429 keep the device guarded, arm a retry, and a later read gives live without a reload', async () => {
    const { service, timers, changes, fire } = await oldOffCache({ answers: ['fail', 'pass'] });
    await service.refresh('p1');
    // Today: `local`, the device pays and claims by itself although the server owns the economy.
    expect(service.guarded('p1'), 'expected no local gold, XP or claims after the failed read').toBe(true);
    expect(service.mode('p1')).toBe('offline');
    expect(await service.command({ kind: 'shop', profileId: 'p1', itemId: 'cap:rot' })).toEqual({ kind: 'offline' });
    // The indicator of #2520: shown after a failed read.
    expect(service.offline()).toBe(true);
    expect(timers.map(t => t.ms), 'expected one retry armed').toEqual([OFFLINE_RETRY_MS[0]]);
    const before = changes.n;
    fire();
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
    const { service, timers, fire } = await oldOffCache({ answers: ['fail', 'fail', 'fail'] });
    await service.refresh('p1');
    for (let i = 0; i < 2; i++) { fire(); await vi.waitFor(() => { expect(timers).toHaveLength(1); }); }
    expect(timers.map(t => t.ms)).toEqual([OFFLINE_RETRY_MS[2]]);
  });

  it('never reads again before the Retry-After of a 429 (the rule of identity-retry.ts)', async () => {
    const { service, timers, fire } = await oldOffCache({ answers: ['fail', 'pass'], retryAfter: '60' });
    await service.refresh('p1');
    expect(timers.map(t => t.ms), 'expected the retry no earlier than Retry-After').toEqual([60_000]);
    fire();
    await vi.waitFor(() => { expect(service.mode('p1')).toBe('live'); });
  });

  it('a retry armed before a 429 with Retry-After waits out the rest of the window instead of reading', async () => {
    const { service, timers, fire, reads } = await oldOffCache({ answers: ['fail', { retryAfter: '60' }, 'pass'] });
    await service.refresh('p1');
    expect(timers.map(t => t.ms)).toEqual([OFFLINE_RETRY_MS[0]]);
    // Another read (a visit, a settled match) meets a 429 with Retry-After while the 5 s retry is armed.
    await service.refresh('p1');
    expect(reads.n).toBe(2);
    fire();
    expect(reads.n, 'expected no read inside the Retry-After window').toBe(2);
    expect(timers.map(t => t.ms)).toEqual([60_000 - OFFLINE_RETRY_MS[0]]);
    fire();
    await vi.waitFor(() => { expect(service.mode('p1')).toBe('live'); });
    expect(reads.n).toBe(3);
  });

  it('a new sign-in on the same page shows no indicator and owes no visit while its first read is pending', async () => {
    const { service, a, signIn, requests } = await oldOffCache({ answers: ['fail'] });
    await service.refresh('p1');
    expect(service.offline()).toBe(true);
    signIn(null);
    expect(service.offline()).toBe(false);
    signIn({ accountId: a.id, csrfToken: 'a-new-session' });
    expect(service.mode('p1')).toBe('offline');
    expect(service.offline(), 'expected no indicator while the new first read is pending').toBe(false);
    // The new session's activation sends its W01 visit at once instead of holding it as owed (economy-visits.ts `owed`).
    requests.length = 0;
    await service.visit('p1');
    expect(requests[0], 'expected the visit POST, not an owed visit').toBe('POST /account/quests/visit');
  });

  it('a new session starts the retry back-off again; the Retry-After window stays (the cap is per IP)', async () => {
    const { service, timers, fire, a, signIn, requests } = await oldOffCache({ answers: ['fail', 'fail', 'fail', 'fail', { retryAfter: '60' }] });
    await service.refresh('p1');
    for (let i = 0; i < 2; i++) { fire(); await vi.waitFor(() => { expect(timers).toHaveLength(1); }); }
    expect(timers.map(t => t.ms)).toEqual([OFFLINE_RETRY_MS[2]]);
    signIn({ accountId: a.id, csrfToken: 'session-b' });
    fire();
    await vi.waitFor(() => { expect(timers).toHaveLength(1); });
    expect(timers.map(t => t.ms), 'expected the first back-off step for the new session').toEqual([OFFLINE_RETRY_MS[0]]);
    // Session B meets a 429 with Retry-After: session C on the same page keeps that window.
    fire();
    await vi.waitFor(() => { expect(timers.map(t => t.ms)).toEqual([60_000]); });
    signIn({ accountId: a.id, csrfToken: 'session-c' });
    requests.length = 0;
    await service.refresh('p1');
    expect(requests).toEqual([]);
  });

  describe('a wake inside the Retry-After window sends nothing (the rule of identity-retry.ts: timer and wakes)', () => {
    it('online (a plain refresh): no request inside the window, one read after it', async () => {
      const { service, timers, fire, clock, requests } = await oldOffCache({ answers: [{ retryAfter: '60' }, 'pass'] });
      await service.refresh('p1');
      expect(timers.map(t => t.ms)).toEqual([60_000]);
      requests.length = 0;
      clock.now += 10_000;
      await service.refresh('p1');
      expect(requests, 'expected no request inside the window').toEqual([]);
      expect(timers).toHaveLength(1);
      fire();
      await vi.waitFor(() => { expect(service.mode('p1')).toBe('live'); });
      expect(requests).toEqual(['GET /account/economy/p1']);
    });

    it('visible (an activation): no visit POST and no read inside the window; the visit goes out after it', async () => {
      const { service, timers, fire, clock, requests } = await oldOffCache({ answers: [{ retryAfter: '60' }, 'pass', 'pass', 'pass'] });
      await service.refresh('p1');
      requests.length = 0;
      clock.now += 10_000;
      await service.visit('p1');
      expect(requests, 'expected no visit POST and no read inside the window').toEqual([]);
      expect(timers).toHaveLength(1);
      fire();
      await vi.waitFor(() => { expect(requests).toContain('POST /account/quests/visit'); });
      expect(requests[0]).toBe('GET /account/economy/p1');
      expect(requests.filter(r => r === 'POST /account/quests/visit')).toHaveLength(1);
    });

    it('a live device: a wake inside the window is read once after it', async () => {
      const { service, timers, fire, clock, requests } = await oldOffCache({ answers: ['pass', { retryAfter: '60' }, 'pass'] });
      await service.refresh('p1');
      expect(service.mode('p1')).toBe('live');
      await service.refresh('p1');
      expect(timers).toEqual([]);
      requests.length = 0;
      clock.now += 10_000;
      await service.refresh('p1');
      expect(requests).toEqual([]);
      expect(timers.map(t => t.ms)).toEqual([50_000]);
      fire();
      await vi.waitFor(() => { expect(requests).toEqual(['GET /account/economy/p1']); });
    });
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

  // Train 18: the signed-in Konto scenarios answer every unrouted API path with 401, and the chip showed on all of them.
  describe('a 401 is an answer of the server, not a lost connection (the #2520 rule)', () => {
    for (const noCache of [true, false]) {
      it(`${noCache ? 'no economy cache' : 'an old live: false cache'}: guarded, but no indicator`, async () => {
        const { service } = await oldOffCache({ answers: ['unauthorized'], noCache });
        await service.refresh('p1');
        expect(service.guarded('p1'), 'expected no local award while the economy is not known').toBe(true);
        expect(service.offline(), 'expected no offline indicator after a 401').toBe(false);
      });
    }
  });
});
