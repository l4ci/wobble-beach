import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { ACH_TIERS } from '@wobble/shared/match';
import { ROUTES, routePath } from '@wobble/shared/protocol';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { DEFAULT_CLAIM_LIMITS } from '../src/routes/achievements';
import { DEFAULT_TOURNAMENT_LIMITS } from '../src/routes/tournaments';
import { authDeps, login, type Account } from './match-http';

// The command admission seam (#1673): every account command answers its budget's refusal the same way, and each budget family
// counts on its own. The per-route suites test what comes after admission.
const ID = 'a'.repeat(22);
interface Route { method: 'GET' | 'POST'; url: string }
const post = (url: string): Route => ({ method: 'POST', url });
/** Each budget family with every route it charges; routes of one family share one count. */
const FAMILIES: [string, Route[]][] = [
  ['quest claim', [post(ROUTES.questClaim.path)]],
  ['achievement claim', [post(ROUTES.achievementClaim.path)]],
  ['tournament bracket', [post(ROUTES.tournamentBracket.path)]],
  ['tournament registration', [post(ROUTES.tournamentRegistration.path)]],
  ['shop purchase', [post(ROUTES.shopPurchase.path), post(ROUTES.shopSetPurchase.path)]],
  ['match issue and join', [post(ROUTES.matchTicket.path), post(ROUTES.matchRankedPass.path), post(routePath(ROUTES.matchJoin.path, { id: ID }))]],
  ['match checkpoint', [post(routePath(ROUTES.matchCheckpoint.path, { id: ID }))]],
  ['match start mark and release', [post(routePath(ROUTES.matchStart.path, { id: ID })), post(routePath(ROUTES.matchRelease.path, { id: ID }))]],
  ['match status and quest visit', [{ method: 'GET', url: routePath(ROUTES.matchStatus.path, { id: ID }) }, post(ROUTES.questVisit.path)]],
  ['public id read', [post(routePath(ROUTES.matchPublicId.path, { id: ID }))]],
  ['match submit', [post(routePath(ROUTES.matchResult.path, { id: ID }))]],
];

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

/** Every family at one command a minute. */
async function setup() {
  let now = Date.UTC(2026, 10, 16, 10);
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const app = await testApp({
    store, ...auth.deps,
    matches: {
      enabled: true, sweepMs: 0,
      limits: { issueJoinPerMinute: 1, checkpointPerMinute: 1, statusPerMinute: 1, submitPerMinute: 1 },
      claims: { claimsPerMinute: 1 }, shop: { purchasesPerMinute: 1 }, tournaments: { bracketsPerMinute: 1, registrationsPerMinute: 1 },
    },
  } as AppDeps);
  closers.push(() => app.close());
  const send = (a: Account, r: Route) => app.inject(r.method === 'GET'
    ? { method: 'GET', url: r.url, headers: a.headers }
    : { method: 'POST', url: r.url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: '{}' });
  return { send, account: (name: string) => login(app, store, auth.token, name), advance: (ms: number) => { now += ms; } };
}
const refusal = (res: { statusCode: number; headers: Record<string, unknown>; json(): unknown }) =>
  [res.statusCode, res.headers['retry-after'], res.headers['cache-control'], res.json()];
const RATE_LIMITED = [429, '60', 'no-store', { error: 'rate-limit' }];

describe('command admission', () => {
  it('answers 429 rate-limit with Retry-After 60, uncached, for every family, and each family counts on its own', async () => {
    const r = await setup(), a = await r.account('admission');
    for (const [family, [first, ...siblings]] of FAMILIES) {
      // Not limited by any family exhausted before it; the refused body still costs the command (the budget runs first).
      expect((await r.send(a, first!)).statusCode, family).not.toBe(429);
      expect(refusal(await r.send(a, first!)), `${family}: ${first!.url}`).toEqual(RATE_LIMITED);
      for (const s of siblings) expect(refusal(await r.send(a, s)), `${family}: ${s.url}`).toEqual(RATE_LIMITED);
    }
  });

  it('counts per account, and a minute later admits again', async () => {
    const r = await setup(), a = await r.account('per-account'), b = await r.account('per-account-b');
    const all = FAMILIES.map(([, routes]) => routes[0]!);
    for (const route of all) await r.send(a, route);
    for (const route of all) expect((await r.send(b, route)).statusCode, route.url).not.toBe(429);
    for (const route of all) expect((await r.send(a, route)).statusCode, route.url).toBe(429);
    r.advance(61_000);
    for (const route of all) expect((await r.send(a, route)).statusCode, route.url).not.toBe(429);
  });

  it('default budgets fit an honest player', () => {
    expect(DEFAULT_CLAIM_LIMITS.claimsPerMinute).toBeGreaterThanOrEqual(ACH_TIERS.reduce((n, t) => n + t.thresholds.length, 0));
    expect(DEFAULT_TOURNAMENT_LIMITS.registrationsPerMinute).toBeGreaterThanOrEqual(10);
    expect(DEFAULT_TOURNAMENT_LIMITS.bracketsPerMinute).toBeGreaterThanOrEqual(5);
  });
});
