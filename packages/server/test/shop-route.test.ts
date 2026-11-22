import { afterEach, describe, expect, it } from 'vitest';
import { CATALOGUE_VERSION } from '@wobble/shared/match';
import { ROUTES } from '@wobble/shared/protocol';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { memoryLedgerStore } from '../src/ledger';
import { authDeps, login, type Account } from './match-http';
import { CAP, CAP_PRICE, SUMMER, WITCH } from './shop-contract';

// The purchase route (#1344): shape checks, refusal codes, rate budget, dark without MATCH_VERIFY.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const PURCHASES = ROUTES.shopPurchase.path;

async function setup(enabled = true, limits: { purchasesPerMinute?: number } = {}) {
  const now = SUMMER;
  const ledger = memoryLedgerStore(), store = memoryStore(() => now, ledger), auth = authDeps(memoryAuthStore(), () => now);
  const app = await buildApp({ store, ...auth.deps, matches: { enabled, now: () => now, sweepMs: 0, shop: limits } } as AppDeps);
  closers.push(() => app.close());
  const post = (a: Account, payload: unknown) => app.inject({ method: 'POST', url: PURCHASES, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const account = async (name: string): Promise<Account & { id: string }> => {
    const a = await login(app, store, auth.token, name);
    const session = await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers });
    const id = (session.json() as { accountId: string }).accountId;
    const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const doc = { key: 'profile:p1', body: { id: 'p1', name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now };
    const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ local: [doc], accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
    expect(res.statusCode).toBe(200);
    return { ...a, id };
  };
  const fund = (accountId: string, gold: number) => ledger.post(accountId, 'p1', () => ({
    result: undefined, entries: [{ ticketId: 'fund', accountId, profileId: 'p1', source: 'level', gold, xp: 0, economyVersion: 0, bookedAt: 1 }],
    balance: { gold, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 },
  }));
  return { app, store, post, account, fund };
}
const body = (over: Record<string, unknown> = {}) => ({ profileId: 'p1', itemId: CAP, quoteVersion: CATALOGUE_VERSION, requestId: 'req-1', ...over });

describe('shop purchase route', () => {
  it('books a purchase and answers a repeat of its request id with the same reply', async () => {
    const r = await setup(), a = await r.account('shop-ok');
    r.fund(a.id, 100);
    const first = await r.post(a, body());
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.json()).toEqual({ requestId: 'req-1', profileId: 'p1', itemId: CAP, price: CAP_PRICE });
    const again = await r.post(a, body());
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(first.json());
    expect(await r.store.ledger.balance(a.id, 'p1')).toMatchObject({ gold: 100 - CAP_PRICE });
  });

  it('answers each refusal with its own code and books nothing', async () => {
    const r = await setup(), a = await r.account('shop-refuse');
    r.fund(a.id, 100);
    await r.post(a, body());
    const cases: [Record<string, unknown>, number, unknown][] = [
      [{ quoteVersion: CATALOGUE_VERSION + 1, requestId: 'q1' }, 409, { error: 'stale-quote', version: CATALOGUE_VERSION }],
      [{ itemId: 'bumps', requestId: 'q2' }, 400, { error: 'not-for-sale' }],
      [{ profileId: 'ghost', requestId: 'q3' }, 400, { error: 'unknown-profile' }],
      [{ itemId: 'spacesuit', requestId: 'q4' }, 409, { error: 'short', missing: 400 - (100 - CAP_PRICE) }],
      [{ itemId: WITCH, requestId: 'q5' }, 409, { error: 'out-of-season' }],
      [{ requestId: 'q6' }, 409, { error: 'owned' }],
      [{ itemId: 'headband:rot' }, 409, { error: 'request-reused' }],
    ];
    for (const [over, status, reply] of cases) {
      const res = await r.post(a, body(over));
      expect([res.statusCode, res.json()]).toEqual([status, reply]);
    }
    expect((await r.store.ledger.entries(a.id)).filter(e => e.source === 'purchase')).toHaveLength(1);
  });

  it('refuses malformed requests', async () => {
    const r = await setup(), a = await r.account('shop-shape');
    for (const bad of [{}, body({ quoteVersion: '1' }), body({ requestId: '' }), body({ requestId: 'x'.repeat(65) }), body({ itemId: 'a b' }), body({ profileId: 'p/1' }), body({ extra: 1 })]) {
      const res = await r.post(a, bad);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'invalid-purchase' }]);
    }
  });

  it('needs a session', async () => {
    const r = await setup();
    const res = await r.app.inject({ method: 'POST', url: PURCHASES, headers: { origin: 'https://wobble-beach.gg', 'content-type': 'application/json' }, payload: JSON.stringify(body()) });
    expect(res.statusCode).toBe(401);
  });

  it('answers 429 past the per-account budget', async () => {
    const r = await setup(true, { purchasesPerMinute: 2 }), a = await r.account('shop-budget');
    expect((await r.post(a, body({ requestId: 'b1' }))).statusCode).toBe(409);
    expect((await r.post(a, body({ requestId: 'b2' }))).statusCode).toBe(409);
    expect((await r.post(a, body({ requestId: 'b3' }))).statusCode).toBe(429);
  });

  it('is dark without MATCH_VERIFY', async () => {
    const r = await setup(false), a = await r.account('shop-dark');
    expect((await r.post(a, body())).statusCode).toBe(404);
  });
});
