import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { ECONOMY_READS_PER_MINUTE, loadMatchConfig } from '../src/config';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { memoryLedgerStore, type LedgerEntry } from '../src/ledger';
import { authDeps } from './match-http';
import { economyRouteContract, economyUrl } from './economy-route-contract';
import { heldAccount } from './economy-rig';

// The economy read route (#1346 T3) on the memory store.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const NOW = Date.UTC(2026, 6, 1, 12);
let n = 0;

economyRouteContract('memory', async ({ economyLive, epoch = economyLive }) => {
  const ledger = memoryLedgerStore(), { store, auth: authStore } = memoryWorld(() => NOW, ledger, {}, { economyLive });
  const auth = authDeps(authStore, () => NOW);
  if (epoch) await store.cutover.open(NOW);
  const app = await testApp({ store, ...auth.deps, matches: { enabled: true, sweepMs: 0 } });
  closers.push(() => app.close());
  return {
    app,
    async open() { await store.cutover.open(NOW); },
    account: (name, ...ids) => heldAccount(app, store, auth.token, name, ids, NOW),
    async book(accountId, profileId, rows) {
      for (const r of rows) ledger.post(accountId, profileId, () => ({
        result: undefined,
        entries: [{ ticketId: r.source === 'purchase' ? null : `t${++n}`, ...(r.source === 'purchase' ? { requestId: `r${++n}`, itemId: r.itemId } : {}), accountId, profileId, source: r.source, gold: r.gold, xp: r.xp, economyVersion: 0, bookedAt: 1 } satisfies LedgerEntry],
        // The route reads the rows only; the balance row stays as the booking left it.
      }));
    },
  };
});

describe('1346 economy read: budget and bounded read (review)', () => {
  async function live() {
    const ledger = memoryLedgerStore(), { store, auth: authStore } = memoryWorld(() => NOW, ledger, {}, { economyLive: true });
    const auth = authDeps(authStore, () => NOW);
    await store.cutover.open(NOW);
    const app = await testApp({ store, ...auth.deps, matches: { enabled: true, sweepMs: 0 } });
    closers.push(() => app.close());
    const a = await heldAccount(app, store, auth.token, `econ-budget-${++n}`, ['p1'], NOW);
    return { app, store, a };
  }

  it('reads the one profile, never the whole ledger of the account', async () => {
    const { app, store, a } = await live();
    const whole: string[] = [], one: string[] = [];
    const entries = store.ledger.entries.bind(store.ledger), profile = store.ledger.profileEconomy.bind(store.ledger);
    store.ledger.entries = id => { whole.push(id); return entries(id); };
    store.ledger.profileEconomy = (id, p) => { one.push(`${id}/${p}`); return profile(id, p); };
    expect((await app.inject({ method: 'GET', url: economyUrl('p1'), headers: a.headers })).statusCode).toBe(200);
    expect(whole, 'expected no read of the whole ledger').toEqual([]);
    expect(one).toEqual([`${a.id}/p1`]);
  });

  it(`answers 429 past ${ECONOMY_READS_PER_MINUTE} reads a minute from one address`, async () => {
    const { app, a } = await live();
    for (let i = 0; i < ECONOMY_READS_PER_MINUTE; i++) expect((await app.inject({ method: 'GET', url: economyUrl('p1'), headers: a.headers })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: economyUrl('p1'), headers: a.headers })).statusCode, 'expected the budget to hold').toBe(429);
  });
});

describe('1346 ECONOMY_LIVE', () => {
  it('is on only for the value 1', () => {
    expect(loadMatchConfig({}).economyLive).toBe(false);
    for (const v of ['', '0', 'true', 'yes', ' 1']) expect(loadMatchConfig({ ECONOMY_LIVE: v }).economyLive).toBe(false);
    expect(loadMatchConfig({ ECONOMY_LIVE: '1' })).toEqual({ enabled: false, economyLive: true });
  });

  it('serves no route without MATCH_VERIFY', async () => {
    const { store, auth: authStore } = memoryWorld(() => NOW, memoryLedgerStore(), {}, { economyLive: true });
    const auth = authDeps(authStore, () => NOW);
    const app = await testApp({ store, ...auth.deps, matches: { enabled: false } } as AppDeps);
    closers.push(() => app.close());
    const a = await heldAccount(app, store, auth.token, 'econ-off', [], NOW);
    expect((await app.inject({ method: 'GET', url: economyUrl('p1'), headers: a.headers })).statusCode).toBe(404);
  });
});

describe('1485 achievement reward view', () => {
  it('exposes server reached tiers, including baseline-only tiers, without paying anything', async () => {
    const ledger = memoryLedgerStore(), { store, auth: authStore } = memoryWorld(() => NOW, ledger, {}, { economyLive: true });
    const auth = authDeps(authStore, () => NOW);
    await store.cutover.open(NOW);
    const app = await testApp({ store, ...auth.deps, matches: { enabled: true, sweepMs: 0 } });
    closers.push(() => app.close());
    const a = await heldAccount(app, store, auth.token, `ach-view-${++n}`, ['p1'], NOW);
    const { newProfileStats } = await import('@wobble/shared/match');
    await store.achievements.freezeBaseline(a.id, 'p1', { stats: { ...newProfileStats(), wins: 1, longestRally: 20 }, claims: {}, inventory: [], at: NOW });
    const res = await app.inject({ method: 'GET', url: '/account/achievements/p1', headers: a.headers });
    expect(res.statusCode).toBe(200);
    expect((await import('@wobble/shared')).ROUTES.achievementRewards.res(res.json())).toBe(true);
    expect(res.json().tiers).toMatchObject({ wins: 1, rally: 2, replays: 0 });
    expect(res.json().payableTiers).toMatchObject({ wins: 4, rally: 2, replays: 0, wardrobe: 4, goldearned: 0 });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(await store.ledger.entries(a.id)).toEqual([]);
    const refused = await app.inject({ method: 'POST', url: '/account/achievements/claim', headers: a.headers, payload: { profileId: 'p1', id: 'wins', tier: 2, requestId: 'unreached-view-test' } });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: 'unreached' });
    expect(await store.ledger.entries(a.id)).toEqual([]);
    expect((await app.inject({ method: 'GET', url: '/account/achievements/missing', headers: a.headers })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/account/achievements/p1' })).statusCode).toBe(401);
  });
  it('does not expose shadow progress while the economy is off', async () => {
    const { store, auth: authStore } = memoryWorld(() => NOW, memoryLedgerStore());
    const auth = authDeps(authStore, () => NOW);
    const app = await testApp({ store, ...auth.deps, matches: { enabled: true, sweepMs: 0 } });
    closers.push(() => app.close());
    const a = await heldAccount(app, store, auth.token, `ach-dark-${++n}`, ['p1'], NOW);
    const res = await app.inject({ method: 'GET', url: '/account/achievements/p1', headers: a.headers });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ live: false });
  });
});
