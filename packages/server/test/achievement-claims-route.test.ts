import { afterEach, describe, expect, it } from 'vitest';
import { ACH_TIERS } from '@wobble/shared/match';
import { ROUTES } from '@wobble/shared/protocol';
import type { AccountCollection } from '@wobble/shared';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { DEFAULT_CLAIM_LIMITS } from '../src/routes/achievements';
import { authDeps, login, type Account } from './match-http';
import { AT } from './achievement-claims-contract';
import { baselineOf } from '../src/achievement-progress';

// The claim route (#1409): shape checks, refusal codes, rate budget, dark without MATCH_VERIFY. The account's statistics reach a
// tier only through the baseline the cutover freezes (#1481); `frozen: false` leaves them an upload the server never pays.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const CLAIMS = ROUTES.achievementClaim.path;

async function setup(enabled = true, limits: { claimsPerMinute?: number } = {}) {
  const now = AT;
  const store = memoryStore(() => now), auth = authDeps(memoryAuthStore(), () => now);
  const app = await buildApp({ store, ...auth.deps, matches: { enabled, now: () => now, sweepMs: 0, claims: limits } } as AppDeps);
  closers.push(() => app.close());
  const post = (a: Account, payload: unknown) => app.inject({ method: 'POST', url: CLAIMS, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const account = async (name: string, frozen = true): Promise<Account & { id: string }> => {
    const a = await login(app, store, auth.token, name);
    const session = await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers });
    const id = (session.json() as { accountId: string }).accountId;
    const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const docs = [
      { key: 'profile:p1', body: { id: 'p1', name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now },
      { key: 'stats:p1', body: { games: 20, secret: { sun: 10 } }, updatedAt: now },
    ];
    const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ local: docs, accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
    expect(res.statusCode).toBe(200);
    if (frozen) expect(await store.achievements.freezeBaseline(id, 'p1', baselineOf(docs as AccountCollection, 'p1', now))).toBe(true);
    return { ...a, id };
  };
  return { app, store, post, account };
}
const body = (over: Record<string, unknown> = {}) => ({ profileId: 'p1', id: 'games', tier: 1, requestId: 'req-1', ...over });

describe('achievement claim route', () => {
  it('books a claim and answers a repeat of its request id with the same reply', async () => {
    const r = await setup(), a = await r.account('ach-ok');
    const first = await r.post(a, body());
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.json()).toEqual({ requestId: 'req-1', profileId: 'p1', id: 'games', tier: 1, gold: 20 });
    const again = await r.post(a, body());
    expect([again.statusCode, again.json()]).toEqual([200, first.json()]);
    expect(await r.store.ledger.balance(a.id, 'p1')).toMatchObject({ gold: 20 });
  });

  it('answers each refusal with its own code and books nothing', async () => {
    const r = await setup(), a = await r.account('ach-refuse');
    await r.post(a, body());
    const cases: [Record<string, unknown>, number, unknown][] = [
      [{ profileId: 'ghost', requestId: 'q1' }, 400, { error: 'unknown-profile' }],
      [{ id: 'nosuch', requestId: 'q2' }, 400, { error: 'unknown-tier' }],
      [{ tier: 5, requestId: 'q3' }, 400, { error: 'unknown-tier' }],
      [{ id: 'goldearned', requestId: 'q4' }, 400, { error: 'unpaid' }],
      [{ tier: 2, requestId: 'q5' }, 409, { error: 'unreached' }],
      [{ requestId: 'q6' }, 409, { error: 'claimed' }],
      [{ id: 'sun' }, 409, { error: 'request-reused' }],
    ];
    for (const [over, status, reply] of cases) {
      const res = await r.post(a, body(over));
      expect([res.statusCode, res.json()]).toEqual([status, reply]);
    }
    expect((await r.store.ledger.entries(a.id)).filter(e => e.source === 'achievement')).toHaveLength(1);
  });

  it('refuses a tier that only the uploaded statistics reach (#1481): 409 unreached, nothing booked', async () => {
    const r = await setup(), a = await r.account('ach-forged', false);
    for (const over of [{}, { id: 'sun', requestId: 'req-2' }]) {
      const res = await r.post(a, body(over));
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'unreached' }]);
    }
    expect(await r.store.ledger.entries(a.id)).toEqual([]);
  });

  it('refuses malformed requests', async () => {
    const r = await setup(), a = await r.account('ach-shape');
    for (const bad of [{}, body({ tier: '1' }), body({ tier: 1.5 }), body({ tier: 0 }), body({ tier: 101 }), body({ id: 'Games' }), body({ requestId: '' }), body({ profileId: 'p/1' }), body({ extra: 1 })]) {
      const res = await r.post(a, bad);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'invalid-claim' }]);
    }
  });

  it('needs a session', async () => {
    const r = await setup();
    const res = await r.app.inject({ method: 'POST', url: CLAIMS, headers: { origin: 'https://wobble-beach.gg', 'content-type': 'application/json' }, payload: JSON.stringify(body()) });
    expect(res.statusCode).toBe(401);
  });

  it('answers 429 past the per-account budget, which fits claiming every tier of the catalogue at once', async () => {
    expect(DEFAULT_CLAIM_LIMITS.claimsPerMinute).toBeGreaterThanOrEqual(ACH_TIERS.reduce((n, a) => n + a.thresholds.length, 0));
    const r = await setup(true, { claimsPerMinute: 2 }), a = await r.account('ach-budget');
    expect((await r.post(a, body({ tier: 2, requestId: 'b1' }))).statusCode).toBe(409);
    expect((await r.post(a, body({ tier: 2, requestId: 'b2' }))).statusCode).toBe(409);
    expect((await r.post(a, body({ tier: 2, requestId: 'b3' }))).statusCode).toBe(429);
  });

  it('is dark without MATCH_VERIFY', async () => {
    const r = await setup(false), a = await r.account('ach-dark');
    expect((await r.post(a, body())).statusCode).toBe(404);
  });
});
