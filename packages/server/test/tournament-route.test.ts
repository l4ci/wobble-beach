import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { DEFAULT_TOURNAMENT_LIMITS } from '../src/routes/tournaments';
import { DECLARED, TICKETS, authDeps, fixtureOf, login, request, resultUrl, submissionOf, type Account } from './match-http';

// Local tickets that name the profile of each side, and the podium route (#1346 slice 3): shape checks, refusal codes, budget,
// dark without MATCH_VERIFY. The winner of the recorded `tournament-match` fixture is side 0.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const PODIUM = ROUTES.tournamentRegistration.path;

async function setup(enabled = true, limits: { registrationsPerMinute?: number } = {}) {
  const now = 10_000_000;
  const store = memoryStore(() => now), auth = authDeps(memoryAuthStore(), () => now);
  const app = await buildApp({ store, ...auth.deps, matches: { enabled, now: () => now, newSeed: () => fixtureOf('tournament-match').seed, sweepMs: 0, tournaments: limits } } as AppDeps);
  closers.push(() => app.close());
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const account = async (name: string, ids = ['p1', 'p2']): Promise<Account & { id: string }> => {
    const a = await login(app, store, auth.token, name);
    const session = await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers });
    const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const docs = ids.map(id => ({ key: `profile:${id}`, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now }));
    const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ local: docs, accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
    expect(res.statusCode).toBe(200);
    return { ...a, id: (session.json() as { accountId: string }).accountId };
  };
  const fx = fixtureOf('tournament-match');
  /** Issues a tournament ticket for the recorded match; `play` also submits its log. Answers the ticket id. */
  const ticket = async (a: Account, sides: Record<string, unknown>, play = true): Promise<string> => {
    const issued = await post(a, TICKETS, { ...request(fx), ...sides, ...((sides.profiles as (string | null)[])[1] === null ? {} : { declared1: DECLARED }) });
    expect(issued.statusCode).toBe(201);
    const id = (issued.json() as { id: string }).id;
    if (play) expect((await post(a, resultUrl(id), submissionOf(fx))).statusCode).toBe(200);
    return id;
  };
  return { app, store, post, account, ticket };
}

/** The recorded tournament match asked for as a local two-player ticket (the fixture of `2p-custom-short` plays outside the allowed rules). */
const twoPlayer = () => { const base = request(fixtureOf('tournament-match')); return { ...base, mode: '2p', rules: { ...base.rules, mode: '2p' } }; };

describe('local ticket with profiles', () => {
  it('issues a two-player ticket with a guest on side 0 and a profile on side 1, answering the side-0 view', async () => {
    const r = await setup(), a = await r.account('lt-side1');
    for (const profiles of [[null, 'p1'], ['p1', 'p2'], ['p2', null]]) {
      const issued = await r.post(a, TICKETS, { ...twoPlayer(), profiles, ...(profiles[1] === null ? {} : { declared1: DECLARED }) });
      expect([issued.statusCode, issued.json()]).toMatchObject([201, { side: 0, mode: '2p' }]);
    }
    const tournament = await r.post(a, TICKETS, { ...request(fixtureOf('tournament-match')), profiles: [null, 'p1'], declared1: DECLARED });
    expect([tournament.statusCode, tournament.json()]).toMatchObject([201, { side: 0, mode: 'tournament' }]);
  });

  it('refuses a malformed profiles claim with 400 invalid-ticket', async () => {
    const r = await setup(), a = await r.account('lt-shape');
    const fx = twoPlayer(), bot = request(fixtureOf('bot-hard-win'));
    const cases: Record<string, unknown>[] = [
      { ...bot, profiles: ['p1', null] },
      { ...fx, profileId: 'p1', profiles: ['p1', null] },
      { ...fx, profiles: ['p1', 'p1'], declared1: DECLARED },
      { ...fx, profiles: ['p1', 'p2'] },
      { ...fx, profiles: ['p1', null], declared1: DECLARED },
      { ...fx, profiles: [null, null] },
      { ...fx, declared1: DECLARED },
      { ...fx, profiles: ['p1'] },
    ];
    for (const body of cases) {
      const res = await r.post(a, TICKETS, body);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'invalid-ticket' }]);
    }
  });

  it('refuses a profile the account does not hold, on either side, with 400 unknown-profile', async () => {
    const r = await setup(), a = await r.account('lt-unknown');
    for (const profiles of [['p1', 'ghost'], ['ghost', 'p1'], [null, 'ghost']]) {
      const res = await r.post(a, TICKETS, { ...twoPlayer(), profiles, declared1: DECLARED });
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'unknown-profile' }]);
    }
  });
});

describe('tournament podium route', () => {
  it('books a won bracket once: 201 booked, 200 already, the gold in the ledger', async () => {
    const r = await setup(), a = await r.account('tp-ok');
    const id = await r.ticket(a, { profiles: ['p1', null] });
    const first = await r.post(a, PODIUM, { profileId: 'p1', matches: [{ ticketId: id, winnerSide: 0 }] });
    expect([first.statusCode, first.json(), first.headers['cache-control']]).toEqual([201, { status: 'booked' }, 'no-store']);
    const again = await r.post(a, PODIUM, { profileId: 'p1', matches: [{ ticketId: id, winnerSide: 0 }] });
    expect([again.statusCode, again.json()]).toEqual([200, { status: 'already' }]);
    expect((await r.store.ledger.entries(a.id)).filter(e => e.source === 'tournament')).toEqual([expect.objectContaining({ ticketId: `tournament:${id}`, profileId: 'p1', gold: 60, xp: 0 })]);
  });

  it('answers each refusal with its own code and books nothing', async () => {
    const r = await setup(), a = await r.account('tp-refuse');
    const open = await r.ticket(a, { profiles: ['p1', null] }, false);
    const lost = await r.ticket(a, { profiles: [null, 'p1'] });
    const won = await r.ticket(a, { profiles: ['p1', null] });
    const cases: [unknown, number, unknown][] = [
      [{ profileId: 'ghost', matches: [{ ticketId: won, winnerSide: 0 }] }, 400, { error: 'unknown-profile' }],
      [{ profileId: 'p1', matches: [{ ticketId: open, winnerSide: 0 }] }, 409, { error: 'unsettled' }],
      [{ profileId: 'p1', matches: [{ ticketId: lost, winnerSide: 0 }] }, 422, { error: 'refused' }],
      [{ profileId: 'p1', matches: [{ ticketId: won, winnerSide: 1 }] }, 422, { error: 'refused' }],
      [{ profileId: 'p2', matches: [{ ticketId: won, winnerSide: 0 }] }, 422, { error: 'refused' }],
      [{ profileId: 'p1', matches: [{ ticketId: 'nothing', winnerSide: 0 }] }, 422, { error: 'refused' }],
    ];
    for (const [body, status, reply] of cases) {
      const res = await r.post(a, PODIUM, body);
      expect([res.statusCode, res.json()]).toEqual([status, reply]);
    }
    expect((await r.store.ledger.entries(a.id)).filter(e => e.source === 'tournament')).toEqual([]);
  });

  it('refuses malformed requests with 400 invalid-registration', async () => {
    const r = await setup(), a = await r.account('tp-shape');
    const m = { ticketId: 't1', winnerSide: 0 };
    for (const bad of [{}, { profileId: 'p1' }, { profileId: 'p1', matches: [] }, { profileId: 'p1', matches: [m, m] }, { profileId: 'p1', matches: [{ ticketId: 't1', winnerSide: 2 }] },
      { profileId: 'p/1', matches: [m] }, { profileId: 'p1', matches: [m], extra: 1 }, { profileId: 'p1', matches: Array.from({ length: 33 }, (_, i) => ({ ticketId: `t${i}`, winnerSide: 0 })) }]) {
      const res = await r.post(a, PODIUM, bad);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'invalid-registration' }]);
    }
  });

  it('needs a session', async () => {
    const r = await setup();
    const res = await r.app.inject({ method: 'POST', url: PODIUM, headers: { origin: 'https://wobble-beach.gg', 'content-type': 'application/json' }, payload: JSON.stringify({ profileId: 'p1', matches: [{ ticketId: 't1', winnerSide: 0 }] }) });
    expect(res.statusCode).toBe(401);
  });

  it('answers 429 past the per-account budget', async () => {
    expect(DEFAULT_TOURNAMENT_LIMITS.registrationsPerMinute).toBeGreaterThanOrEqual(10);
    const r = await setup(true, { registrationsPerMinute: 2 }), a = await r.account('tp-budget');
    const body = { profileId: 'p1', matches: [{ ticketId: 'none', winnerSide: 0 }] };
    expect((await r.post(a, PODIUM, body)).statusCode).toBe(422);
    expect((await r.post(a, PODIUM, body)).statusCode).toBe(422);
    expect((await r.post(a, PODIUM, body)).statusCode).toBe(429);
  });

  it('is dark without MATCH_VERIFY', async () => {
    const r = await setup(false), a = await r.account('tp-dark');
    expect((await r.post(a, PODIUM, { profileId: 'p1', matches: [{ ticketId: 't1', winnerSide: 0 }] })).statusCode).toBe(404);
  });
});
