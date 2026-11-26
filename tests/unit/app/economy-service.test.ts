import { describe, expect, it } from 'vitest';
import { ROUTES, type EconomyReply } from '@wobble/shared/protocol';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { createEconomyService } from '../../../src/app/economy-service';
import { economyApi, economyRig, fetchVia, ORIGIN, type Held } from './economy-rig';

const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};

/** One profile with a booked bot win: the ledger row the live route reports. */
async function booked(economyLive: boolean, opts: { matches?: boolean } = {}) {
  const r = await economyRig({ economyLive, ...opts });
  const a = await r.account('svc', 'p1');
  if (opts.matches !== false) {
    const { ticket, submission } = await r.ticketAndLog(a, 'p1');
    const sent = await r.client(a).submit(ticket.id, submission);
    expect(sent).toMatchObject({ ok: true, body: { status: 'accepted' } });
  }
  return { r, a };
}
const serviceOf = (r: Awaited<ReturnType<typeof economyRig>>, a: Held | null, over: { fetch?: typeof fetch; kv?: KeyValueStore; pending?: number } = {}) => {
  const kv = over.kv ?? memory(), changes = { n: 0 }, calls: string[] = [];
  const base = a ? fetchVia(r.app, a) : (async () => { throw new Error('no request expected'); }) as typeof fetch;
  const spy = ((url: string | URL | Request, init?: RequestInit) => { calls.push(String(url)); return (over.fetch ?? base)(url, init); }) as typeof fetch;
  const service = createEconomyService({
    kv, api: economyApi(spy, a), online: () => true, newRequestId: () => 'req',
    session: () => (a ? { accountId: a.id, csrfToken: a.headers['x-csrf-token']! } : null), changed: () => { changes.n++; }, pending: () => over.pending ?? 0,
  });
  return { service, kv, changes, calls };
};

describe('economy service against the real economy route', () => {
  it('live: true fills the view with the server numbers and counts the change', async () => {
    const { r, a } = await booked(true);
    const rows = await r.ledgerRows(a);
    const { service, changes, calls } = serviceOf(r, a, { pending: 12 });
    expect(service.view('p1')).toBeNull();
    // No answer yet: the profile waits for this first read (#1347 T9).
    expect(service.mode('p1')).toBe('offline');
    await service.refresh('p1');
    expect(calls).toEqual([`${ORIGIN}${r.economyUrl('p1')}`]);
    expect(service.view('p1')).toEqual({ gold: rows.reduce((n, e) => n + e.gold, 0), xp: rows.reduce((n, e) => n + e.xp, 0), owned: [], revision: rows.length, quests: null });
    expect(rows.length).toBeGreaterThan(0);
    expect(service.live('p1')).toBe(true);
    expect(service.shown('p1')).toEqual({ gold: service.view('p1')!.gold, xp: service.view('p1')!.xp, pending: 12 });
    expect(changes.n).toBe(1);
  });

  it('keeps the view over a new service on the same store, for the same account only', async () => {
    const { r, a } = await booked(true);
    const first = serviceOf(r, a);
    await first.service.refresh('p1');
    expect(serviceOf(r, a, { kv: first.kv }).service.view('p1')).toEqual(first.service.view('p1'));
    expect(serviceOf(r, null, { kv: first.kv }).service.view('p1')).toBeNull();
  });

  it('a live: false reply after a live: true one empties the cache of the account', async () => {
    const { r, a } = await booked(true);
    const { service, kv, changes } = serviceOf(r, a);
    await service.refresh('p1');
    expect(service.live('p1')).toBe(true);
    const off = await booked(false);
    const dark = serviceOf(off.r, off.a, { kv });
    // Same account id is needed: a switched-off server answers for the account that signs in there.
    const key = JSON.parse(kv.get('bv.economy.v1')!) as { accounts: Record<string, unknown> };
    kv.set('bv.economy.v1', JSON.stringify({ version: 1, accounts: { [off.a.id]: Object.values(key.accounts)[0] } }));
    expect(dark.service.live('p1')).toBe(true);
    await dark.service.refresh('p1');
    expect(dark.service.view('p1')).toBeNull();
    // The answer stays cached as an empty account: known, and not live (#1347 T9).
    expect(JSON.parse(kv.get('bv.economy.v1')!).accounts[off.a.id]).toEqual({});
    expect(dark.changes.n).toBe(1);
    expect(changes.n).toBe(1);
  });

  it('a 404 (MATCH_VERIFY off) empties the cache', async () => {
    const { r, a } = await booked(true);
    const { service, kv } = serviceOf(r, a);
    await service.refresh('p1');
    expect(service.live('p1')).toBe(true);
    const off = await economyRig({ economyLive: true, matches: false });
    const b = await off.account('svc2', 'p1');
    const cache = JSON.parse(kv.get('bv.economy.v1')!) as { accounts: Record<string, unknown> };
    kv.set('bv.economy.v1', JSON.stringify({ version: 1, accounts: { [b.id]: Object.values(cache.accounts)[0] } }));
    const s404 = serviceOf(off, b, { kv });
    expect(s404.service.live('p1')).toBe(true);
    await s404.service.refresh('p1');
    expect(s404.service.view('p1')).toBeNull();
    expect(s404.changes.n).toBe(1);
  });

  it('an unknown-profile 404 drops only that profile: the other profiles of the account stay live', async () => {
    const { r, a } = await booked(true);
    const { service, kv, changes } = serviceOf(r, a);
    await service.refresh('p1');
    expect(service.live('p1')).toBe(true);
    // A profile made on this device and not pushed yet: the server does not know it.
    const cache = JSON.parse(kv.get('bv.economy.v1')!) as { accounts: Record<string, Record<string, unknown>> };
    cache.accounts[a.id]!.fresh = { gold: 1, xp: 1, owned: [], revision: 1 };
    kv.set('bv.economy.v1', JSON.stringify(cache));
    await service.refresh('fresh');
    expect(service.live('p1'), 'expected p1 to stay live').toBe(true);
    expect(service.view('fresh')).toBeNull();
    expect(changes.n).toBe(2);
    // Nothing cached for an unknown profile: nothing changes, nothing re-renders.
    await service.refresh('never');
    expect(service.live('p1')).toBe(true);
    expect(changes.n).toBe(2);
  });

  it('a network error, a 5xx, a 401 and an invalid reply keep the cache unchanged', async () => {
    const { r, a } = await booked(true);
    const { service, kv, changes } = serviceOf(r, a);
    await service.refresh('p1');
    const before = service.view('p1');
    const faults: [string, typeof fetch][] = [
      ['network', (async () => { throw new TypeError('network'); }) as typeof fetch],
      ['5xx', (async () => new Response('{"error":"x"}', { status: 503 })) as typeof fetch],
      ['401', (async () => new Response('{"error":"unauthorized"}', { status: 401 })) as typeof fetch],
      ['invalid', (async () => new Response('{"live":false,"gold":3}', { status: 200 })) as typeof fetch],
      ['html', (async () => new Response('<html>', { status: 200 })) as typeof fetch],
    ];
    for (const [name, f] of faults) {
      const s = serviceOf(r, a, { kv, fetch: f });
      await expect(s.service.refresh('p1'), name).resolves.toBeUndefined();
      expect(s.service.view('p1'), name).toEqual(before);
      // A network error is news too (the shop asks for a connection), but the cached numbers stay.
      expect(s.changes.n, name).toBe(name === 'network' ? 1 : 0);
      expect(s.service.offline(), name).toBe(name === 'network');
    }
    expect(changes.n).toBe(1);
  });

  it('a guest (no session) makes no request and has no view', async () => {
    const { r } = await booked(true);
    const { service, calls, changes } = serviceOf(r, null);
    await service.refresh('p1');
    expect(calls).toEqual([]);
    expect(service.view('p1')).toBeNull();
    expect(service.shown('p1')).toBeNull();
    expect(changes.n).toBe(0);
  });

  it('a signed-in account without a device secret makes no request', async () => {
    const { r, a } = await booked(true);
    const calls: string[] = [];
    const f = (async (u: string) => { calls.push(u); throw new Error('x'); }) as unknown as typeof fetch;
    const s = createEconomyService({ kv: memory(), api: economyApi(f, a, { device: null }), online: () => true, newRequestId: () => 'req', session: () => ({ accountId: a.id, csrfToken: 'x' }), changed: () => undefined, pending: () => 0 });
    await s.refresh('p1');
    expect(calls).toEqual([]);
    expect(r).toBeTruthy();
  });

  describe('1533 a signed-in client waits for its first economy read (maintainer decision on #1347, 2026-11-25)', () => {
    it('before any answer the profile pays nothing locally and sends no command; a live: false answer is cached and gives local, also offline', async () => {
      const { r, a } = await booked(false, { matches: false });
      const { service, kv, changes } = serviceOf(r, a);
      expect(service.guarded('p1'), 'expected the award guard while no answer came').toBe(true);
      expect(service.live('p1'), 'expected the wait not to count as confirmed live').toBe(false);
      expect(service.mode('p1')).toBe('offline');
      expect(await service.command({ kind: 'shop', profileId: 'p1', itemId: 'cap:rot' })).toEqual({ kind: 'offline' });
      await service.refresh('p1');
      expect(service.guarded('p1')).toBe(false);
      expect(service.mode('p1')).toBe('local');
      expect(changes.n, 'expected the answer to re-render').toBe(1);
      const offline = serviceOf(r, a, { kv, fetch: (async () => { throw new TypeError('network'); }) as typeof fetch });
      await offline.service.refresh('p1');
      expect(offline.service.guarded('p1')).toBe(false);
      expect(offline.service.mode('p1')).toBe('local');
    });
    it('a failed first read keeps the wait: a network error, a 5xx and an invalid reply', async () => {
      const { r, a } = await booked(false, { matches: false });
      for (const f of [async () => { throw new TypeError('network'); }, async () => new Response('{}', { status: 503 }), async () => new Response('<html>', { status: 200 })]) {
        const { service } = serviceOf(r, a, { fetch: f as typeof fetch });
        await service.refresh('p1');
        expect(service.guarded('p1')).toBe(true);
        expect(service.live('p1')).toBe(false);
        expect(service.mode('p1')).toBe('offline');
      }
    });
    it('an unknown-profile answer ends the wait for that profile only', async () => {
      const { r, a } = await booked(true, { matches: false });
      const { service } = serviceOf(r, a);
      await service.refresh('never');
      expect(service.guarded('never')).toBe(false);
      expect(service.mode('never')).toBe('local');
    });
    it('a guest and a signed-in device without a secret never wait', async () => {
      const { r, a } = await booked(true, { matches: false });
      expect(serviceOf(r, null).service.guarded('p1')).toBe(false);
      const s = createEconomyService({ kv: memory(), api: economyApi((async () => { throw new Error('x'); }) as unknown as typeof fetch, a, { device: null }), online: () => true, newRequestId: () => 'req', session: () => ({ accountId: a.id, csrfToken: 'x' }), changed: () => undefined, pending: () => 0 });
      await s.refresh('p1');
      expect(s.guarded('p1')).toBe(false);
      expect(s.mode('p1')).toBe('local');
    });
  });

  it('EconomyReply is a union: live: false has no balance', () => {
    const reply: EconomyReply = { live: false } as EconomyReply;
    if (!reply.live) {
      // @ts-expect-error a switched-off reply carries no gold
      void reply.gold;
    }
    expect(ROUTES.accountEconomy.res({ live: false })).toBe(true);
  });
});
