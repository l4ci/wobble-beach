import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { DEFAULT_TOURNAMENT_LIMITS } from '../src/routes/tournaments';
import { decodeFrames } from '../../../tests/fixtures/conformance/conformance';
import { DECLARED, TICKETS, authDeps, fixtureOf, login, request, resultUrl, submissionOf, type Account } from './match-http';

// Local tickets that name the profile of each side, and the podium route (#1346 slice 3): shape checks, refusal codes, budget,
// dark without MATCH_VERIFY. The winner of the recorded `tournament-match` fixture is side 0.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const PODIUM = ROUTES.tournamentRegistration.path, BRACKETS = ROUTES.tournamentBracket.path;
/** Wall time an honest client needs for the recorded match (its ticks at 60 Hz) plus a minute: a local log counts from its ticket's issue (#1497). */
const MATCH_MS = Math.ceil(decodeFrames(fixtureOf('tournament-match').frames).length / 60 * 1000) + 60_000;

async function setup(enabled = true, limits: { registrationsPerMinute?: number; bracketsPerMinute?: number } = {}) {
  let now = 10_000_000;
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
  /** Opens a bracket (a three-player single bracket has one or two matches on its winner path; one won match pays no podium). Answers its id. */
  const bracket = async (a: Account, players = 3, format = 'single'): Promise<string> => {
    const res = await post(a, BRACKETS, { format, players });
    expect(res.statusCode).toBe(201);
    return (res.json() as { bracketId: string }).bracketId;
  };
  /** Issues a tournament ticket of `bracketId` for the recorded match; `play` lets the match's wall time pass and submits its log. Answers the ticket id. */
  const ticket = async (a: Account, sides: Record<string, unknown>, bracketId: string, play = true): Promise<string> => {
    const issued = await post(a, TICKETS, { ...request(fx), ...sides, bracketId, ...((sides.profiles as (string | null)[])[1] === null ? {} : { declared1: DECLARED }) });
    expect(issued.statusCode).toBe(201);
    const id = (issued.json() as { id: string }).id;
    now += play ? MATCH_MS : 1_000;
    if (play) expect((await post(a, resultUrl(id), submissionOf(fx))).statusCode).toBe(200);
    return id;
  };
  return { app, store, post, account, ticket, bracket, advance: (ms: number) => { now += ms; } };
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
    const tournament = await r.post(a, TICKETS, { ...request(fixtureOf('tournament-match')), bracketId: await r.bracket(a), profiles: [null, 'p1'], declared1: DECLARED });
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

  it('takes a bracket id with a tournament ticket only, and a tournament ticket needs one (400 invalid-ticket)', async () => {
    const r = await setup(), a = await r.account('lt-bracket');
    const tournament = request(fixtureOf('tournament-match')), bot = request(fixtureOf('bot-hard-win'));
    const cases: Record<string, unknown>[] = [
      { ...twoPlayer(), profiles: ['p1', null], bracketId: 'br-1' },
      { ...bot, bracketId: 'br-1' },
      { ...tournament, profiles: ['p1', null] },
      { ...tournament, profiles: ['p1', null], bracketId: 'p/1' },
      { ...tournament, profiles: ['p1', null], bracketId: 7 },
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
    // Two won matches: a path of one won match pays no podium (maintainer decision on #1497).
    const bracketId = await r.bracket(a), semi = await r.ticket(a, { profiles: ['p1', null] }, bracketId), id = await r.ticket(a, { profiles: ['p1', null] }, bracketId);
    const body = { profileId: 'p1', bracketId, matches: [{ ticketId: semi, winnerSide: 0 }, { ticketId: id, winnerSide: 0 }] };
    const first = await r.post(a, PODIUM, body);
    expect([first.statusCode, first.json(), first.headers['cache-control']]).toEqual([201, { status: 'booked' }, 'no-store']);
    const again = await r.post(a, PODIUM, body);
    expect([again.statusCode, again.json()]).toEqual([200, { status: 'already' }]);
    expect((await r.store.ledger.entries(a.id)).filter(e => e.source === 'tournament')).toEqual([expect.objectContaining({ ticketId: `tournament:${bracketId}`, profileId: 'p1', gold: 60, xp: 0 })]);
  });

  it('answers each refusal with its own code and books nothing', async () => {
    const r = await setup(), a = await r.account('tp-refuse');
    const bracketId = await r.bracket(a), other = await r.bracket(a), openBracket = await r.bracket(a);
    // The open ticket has a bracket of its own: in `bracketId` it would be a ticket of p1 that the other claims leave out.
    const open = await r.ticket(a, { profiles: ['p1', null] }, openBracket, false);
    const lost = await r.ticket(a, { profiles: [null, 'p1'] }, bracketId);
    const won = await r.ticket(a, { profiles: ['p1', null] }, bracketId);
    const cases: [unknown, number, unknown][] = [
      [{ profileId: 'ghost', bracketId, matches: [{ ticketId: won, winnerSide: 0 }] }, 400, { error: 'unknown-profile' }],
      [{ profileId: 'p1', bracketId: openBracket, matches: [{ ticketId: open, winnerSide: 0 }] }, 409, { error: 'unsettled' }],
      [{ profileId: 'p1', bracketId, matches: [{ ticketId: lost, winnerSide: 0 }] }, 422, { error: 'refused' }],
      [{ profileId: 'p1', bracketId, matches: [{ ticketId: won, winnerSide: 1 }] }, 422, { error: 'refused' }],
      [{ profileId: 'p2', bracketId, matches: [{ ticketId: won, winnerSide: 0 }] }, 422, { error: 'refused' }],
      [{ profileId: 'p1', bracketId, matches: [{ ticketId: 'nothing', winnerSide: 0 }] }, 422, { error: 'refused' }],
      // The ticket belongs to another bracket, and the bracket does not exist.
      [{ profileId: 'p1', bracketId: other, matches: [{ ticketId: won, winnerSide: 0 }] }, 422, { error: 'refused' }],
      [{ profileId: 'p1', bracketId: 'nothing', matches: [{ ticketId: won, winnerSide: 0 }] }, 422, { error: 'refused' }],
    ];
    for (const [body, status, reply] of cases) {
      const res = await r.post(a, PODIUM, body);
      expect([res.statusCode, res.json()]).toEqual([status, reply]);
    }
    expect((await r.store.ledger.entries(a.id)).filter(e => e.source === 'tournament')).toEqual([]);
  });

  it('refuses malformed requests with 400 invalid-registration', async () => {
    const r = await setup(), a = await r.account('tp-shape');
    const m = { ticketId: 't1', winnerSide: 0 }, b = 'br-1';
    for (const bad of [{}, { profileId: 'p1' }, { profileId: 'p1', bracketId: b }, { profileId: 'p1', matches: [m] }, { profileId: 'p1', bracketId: b, matches: [] }, { profileId: 'p1', bracketId: b, matches: [m, m] },
      { profileId: 'p1', bracketId: b, matches: [{ ticketId: 't1', winnerSide: 2 }] }, { profileId: 'p/1', bracketId: b, matches: [m] }, { profileId: 'p1', bracketId: 'b/1', matches: [m] },
      { profileId: 'p1', bracketId: b, matches: [m], extra: 1 }, { profileId: 'p1', bracketId: b, matches: Array.from({ length: 33 }, (_, i) => ({ ticketId: `t${i}`, winnerSide: 0 })) }]) {
      const res = await r.post(a, PODIUM, bad);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'invalid-registration' }]);
    }
  });

  it('needs a session', async () => {
    const r = await setup();
    const res = await r.app.inject({ method: 'POST', url: PODIUM, headers: { origin: 'https://wobble-beach.gg', 'content-type': 'application/json' }, payload: JSON.stringify({ profileId: 'p1', bracketId: 'br-1', matches: [{ ticketId: 't1', winnerSide: 0 }] }) });
    expect(res.statusCode).toBe(401);
  });

  it('answers 429 past the per-account budget', async () => {
    expect(DEFAULT_TOURNAMENT_LIMITS.registrationsPerMinute).toBeGreaterThanOrEqual(10);
    const r = await setup(true, { registrationsPerMinute: 2 }), a = await r.account('tp-budget');
    const body = { profileId: 'p1', bracketId: 'none', matches: [{ ticketId: 'none', winnerSide: 0 }] };
    expect((await r.post(a, PODIUM, body)).statusCode).toBe(422);
    expect((await r.post(a, PODIUM, body)).statusCode).toBe(422);
    expect((await r.post(a, PODIUM, body)).statusCode).toBe(429);
  });

  it('is dark without MATCH_VERIFY', async () => {
    const r = await setup(false), a = await r.account('tp-dark');
    expect((await r.post(a, PODIUM, { profileId: 'p1', bracketId: 'br-1', matches: [{ ticketId: 't1', winnerSide: 0 }] })).statusCode).toBe(404);
    expect((await r.post(a, BRACKETS, { format: 'single', players: 4 })).statusCode).toBe(404);
  });
});

describe('tournament bracket route', () => {
  it('issues a bracket with a fresh id, its format and size, uncached', async () => {
    const r = await setup(), a = await r.account('tb-ok');
    const one = await r.post(a, BRACKETS, { format: 'double', players: 12 }), two = await r.post(a, BRACKETS, { format: 'double', players: 12 });
    expect([one.statusCode, one.json(), one.headers['cache-control']]).toEqual([201, { bracketId: expect.stringMatching(/^[A-Za-z0-9_-]{16,64}$/), format: 'double', players: 12 }, 'no-store']);
    expect((one.json() as { bracketId: string }).bracketId).not.toBe((two.json() as { bracketId: string }).bracketId);
  });

  it('refuses a malformed request with 400 invalid-bracket', async () => {
    const r = await setup(), a = await r.account('tb-shape');
    for (const bad of [{}, { format: 'single' }, { players: 4 }, { format: 'triple', players: 4 }, { format: 'single', players: 2 }, { format: 'single', players: 65 }, { format: 'single', players: 4.5 },
      { format: 'single', players: '4' }, { format: 'single', players: 4, extra: 1 }]) {
      const res = await r.post(a, BRACKETS, bad);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'invalid-bracket' }]);
    }
  });

  it('needs a session', async () => {
    const r = await setup();
    const res = await r.app.inject({ method: 'POST', url: BRACKETS, headers: { origin: 'https://wobble-beach.gg', 'content-type': 'application/json' }, payload: JSON.stringify({ format: 'single', players: 4 }) });
    expect(res.statusCode).toBe(401);
  });

  it('answers 429 past the per-account budget', async () => {
    expect(DEFAULT_TOURNAMENT_LIMITS.bracketsPerMinute).toBeGreaterThanOrEqual(5);
    const r = await setup(true, { bracketsPerMinute: 2 }), a = await r.account('tb-budget');
    expect((await r.post(a, BRACKETS, { format: 'single', players: 4 })).statusCode).toBe(201);
    expect((await r.post(a, BRACKETS, { format: 'single', players: 4 })).statusCode).toBe(201);
    const res = await r.post(a, BRACKETS, { format: 'single', players: 4 });
    expect([res.statusCode, res.json(), res.headers['retry-after']]).toEqual([429, { error: 'rate-limit' }, '60']);
  });
});

describe('tournament ticket and its bracket', () => {
  it('refuses a missing, a foreign and a paid bracket with 400 unknown-bracket and stores no ticket', async () => {
    const r = await setup(), a = await r.account('tk-a'), b = await r.account('tk-b');
    const ticket = (who: Account, bracketId: string) => r.post(who, TICKETS, { ...request(fixtureOf('tournament-match')), profiles: ['p1', null], bracketId });
    const theirs = await r.bracket(b), mine = await r.bracket(a);
    for (const id of ['nothing', theirs]) {
      const res = await ticket(a, id);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'unknown-bracket' }]);
    }
    const semi = await r.ticket(a, { profiles: ['p1', null] }, mine), won = await r.ticket(a, { profiles: ['p1', null] }, mine);
    expect((await r.post(a, PODIUM, { profileId: 'p1', bracketId: mine, matches: [{ ticketId: semi, winnerSide: 0 }, { ticketId: won, winnerSide: 0 }] })).statusCode).toBe(201);
    const paid = await ticket(a, mine);
    expect([paid.statusCode, paid.json()]).toEqual([400, { error: 'unknown-bracket' }]);
    // The foreign bracket is not paid by this account's registration either.
    expect((await r.post(a, PODIUM, { profileId: 'p1', bracketId: theirs, matches: [{ ticketId: won, winnerSide: 0 }] })).statusCode).toBe(422);
  });
});

