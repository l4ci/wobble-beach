import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { authDeps, login, type Account } from './match-http';
import { ZONE, profileBody, questClient, statsBody } from './quest-fixtures';
import type { QuestState } from '../../../src/config/quests';

// The quest claim route (#1408 AC-5): shape checks, refusal codes, rate budget, dark without MATCH_VERIFY. The finished quest is
// the W01 visit quest, which only the server's own visit events move.
const DAY = 86_400_000;
/** Monday 2026-11-16 10:00 UTC: a full week ahead, so W01 can be drawn with any target. */
const MONDAY = Date.UTC(2026, 10, 16, 10);
const pid = questClient.visitingProfile(MONDAY);
const CLAIMS = ROUTES.questClaim.path;
const w01 = (s: QuestState | null) => s!.weekly.quests.find(q => q.typeId === 'W01')!;

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

async function setup(enabled = true, limits: { claimsPerMinute?: number } = {}) {
  let now = MONDAY;
  const store = memoryStore(() => now), auth = authDeps(memoryAuthStore(), () => now);
  const app = await buildApp({ store, ...auth.deps, matches: { enabled, now: () => now, sweepMs: 0, claims: limits } } as AppDeps);
  closers.push(() => app.close());
  const post = (a: Account, payload: unknown) => app.inject({ method: 'POST', url: CLAIMS, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  /** An account whose profile `pid` holds a finished W01 quest by the server's own visits (`finish: false` stops one day short). */
  const account = async (name: string, finish = true): Promise<Account & { id: string; state: QuestState }> => {
    const a = await login(app, store, auth.token, name);
    const id = ((await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string }).accountId;
    const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const docs = [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: now }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: now }];
    const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ local: docs, accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
    expect(res.statusCode).toBe(200);
    const visit = () => app.inject({ method: 'POST', url: ROUTES.questVisit.path, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify({ profileId: pid }) });
    now = MONDAY;
    if (enabled) {
      expect((await visit()).statusCode).toBe(204);
      const target = w01(await store.quests.state(id, pid)).target;
      for (let d = 1; d < (finish ? target : target - 1); d++) { now += DAY; expect((await visit()).statusCode).toBe(204); }
    }
    return { ...a, id, state: (await store.quests.state(id, pid))! };
  };
  return { app, store, post, account };
}
const body = (questId: string, over: Record<string, unknown> = {}) => ({ profileId: pid, questId, requestId: 'req-1', ...over });

describe('quest claim route', () => {
  it('books a finished quest and answers a repeat of its request id with the same reply', async () => {
    const r = await setup(), a = await r.account('quest-ok'), q = w01(a.state);
    expect(q.progress).toBe(q.target);
    const first = await r.post(a, body(q.id));
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.json()).toEqual({ requestId: 'req-1', profileId: pid, questId: q.id, gold: q.gold });
    const again = await r.post(a, body(q.id));
    expect([again.statusCode, again.json()]).toEqual([200, first.json()]);
    expect(await r.store.ledger.balance(a.id, pid)).toMatchObject({ gold: q.gold });
  });

  it('answers each refusal with its own code and books nothing', async () => {
    const r = await setup(), a = await r.account('quest-refuse'), q = w01(a.state), open = a.state.daily.quests[0]!;
    expect(open.progress).toBeLessThan(open.target);
    await r.post(a, body(q.id));
    const cases: [Record<string, unknown>, number, unknown][] = [
      [body(q.id.replace(pid, 'ghost'), { profileId: 'ghost', requestId: 'q1' }), 400, { error: 'unknown-profile' }],
      [body(`${pid}:daily:2026-11-15:A`, { requestId: 'q2' }), 400, { error: 'unknown-quest' }],
      [body(open.id, { requestId: 'q3' }), 409, { error: 'unfinished' }],
      [body(q.id, { requestId: 'q4' }), 409, { error: 'claimed' }],
      [body(open.id), 409, { error: 'request-reused' }],
    ];
    for (const [payload, status, reply] of cases) {
      const res = await r.post(a, payload);
      expect([res.statusCode, res.json()]).toEqual([status, reply]);
    }
    expect((await r.store.ledger.entries(a.id)).filter(e => e.source === 'quest')).toHaveLength(1);
  });

  it('refuses a quest one visit short of its target: 409 unfinished, nothing booked', async () => {
    const r = await setup(), a = await r.account('quest-short', false), q = w01(a.state);
    expect(q.progress).toBe(q.target - 1);
    const res = await r.post(a, body(q.id));
    expect([res.statusCode, res.json()]).toEqual([409, { error: 'unfinished' }]);
    expect(await r.store.ledger.entries(a.id)).toEqual([]);
  });

  it('refuses malformed requests', async () => {
    const r = await setup(), a = await r.account('quest-shape'), q = w01(a.state);
    for (const bad of [{}, body(q.id, { questId: 'W01' }), body(`${pid}:monthly:2026-11-16:R`), body(`${pid}:daily:2026-11-16:a`), body(q.id, { requestId: '' }),
      body(q.id, { profileId: 'p/1' }), body(q.id, { extra: 1 }), body(q.id, { questId: 5 })]) {
      const res = await r.post(a, bad);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'invalid-claim' }]);
    }
  });

  it('needs a session', async () => {
    const r = await setup();
    const res = await r.app.inject({ method: 'POST', url: CLAIMS, headers: { origin: 'https://wobble-beach.gg', 'content-type': 'application/json' }, payload: JSON.stringify(body('x:daily:2026-11-16:A')) });
    expect(res.statusCode).toBe(401);
  });

  it('answers 429 past the per-account budget', async () => {
    const r = await setup(true, { claimsPerMinute: 2 }), a = await r.account('quest-budget'), open = a.state.daily.quests[0]!;
    expect((await r.post(a, body(open.id, { requestId: 'b1' }))).statusCode).toBe(409);
    expect((await r.post(a, body(open.id, { requestId: 'b2' }))).statusCode).toBe(409);
    expect((await r.post(a, body(open.id, { requestId: 'b3' }))).statusCode).toBe(429);
  });

  it('is dark without MATCH_VERIFY', async () => {
    const r = await setup(false), a = await r.account('quest-dark');
    expect((await r.post(a, body(`${pid}:weekly:2026-11-16:R`))).statusCode).toBe(404);
  });
});
