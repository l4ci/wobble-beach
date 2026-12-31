import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared';
import { CAREER, type CareerOpponent } from '../../../src/data/career';
import { CANONICAL_VERSION, ONLINE_LEVEL, startResimulation, MAX_TICKS } from '@wobble/shared/match';
import { MATCH_LOG_BYTES, MATCH_LOG_TICKS, MATCH_MAX_INITIAL_FRAME, MATCH_TICKET_BODY_LIMIT, MATCH_TICKET_TTL_MS, ROUTES, routePath, isMatchStartReply, isMatchTicket, type MatchVerdict } from '@wobble/shared/protocol';
import { decodeFrames, IDLE, type ConformanceFixture } from '../../../tests/fixtures/conformance/conformance';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { matchDigest } from '../src/match-digest';
import { issuedRow, type CommitResult } from '../src/match-store';
import type { RatingChange } from '../src/rating';
import { createVerifier, DEFAULT_MATCH_LIMITS, VerifierTimeoutError } from '../src/match-verifier';
import { TICKETS, authDeps, checksumOf, matchMs, fixtureOf, joinUrl, logOf, login, origin, request, resultUrl, startUrl, releaseUrl, submissionOf, type Account, joinBody, DECLARED } from './match-http';
import { DEFAULT_ENDINGS } from '../src/match-endings';

// Match tickets and the bounded verifier (#1078, slice 2). Dark: the routes exist only with `matches.enabled`.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of closers.splice(0)) await close(); });

type Matches = NonNullable<AppDeps['matches']>;

async function setup(matches: Partial<Matches> | null = {}) {
  let now = 10_000_000, seed = 1, resimCalls = 0, digestCalls = 0, stall = false;
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const resimulate: NonNullable<Matches['resimulate']> = (head, frames) => {
    resimCalls++;
    const real = startResimulation(head, frames);
    return { advance: budget => (stall ? null : real.advance(budget)) };
  };
  const digest: NonNullable<Matches['digest']> = (...args) => { digestCalls++; return matchDigest(...args); };
  const build = async (m: Partial<Matches> | null) => {
    const app = await testApp({ store, ...auth.deps, ...(m === null ? {} : { matches: { enabled: true, newSeed: () => seed, resimulate, digest, ...m } }) } as AppDeps);
    closers.push(() => app.close());
    return app;
  };
  const app = await build(matches);
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  return {
    app, build, store, post,
    account: (name: string) => login(app, store, auth.token, name),
    advance: (ms: number) => { now += ms; },
    setSeed: (s: number) => { seed = s; },
    resimCalls: () => resimCalls,
    /** Log expansions: each digest walks the whole decoded log. */
    digestCalls: () => digestCalls,
    stall: (v: boolean) => { stall = v; },
    /** Stores profile `id` in the account's synced collection, as the client's first account save does. */
    addProfile: async (a: Account, id: string) => {
      const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
      const doc = { key: `profile:${id}`, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now };
      const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
        payload: JSON.stringify({ local: [doc], accountRevision: 0, deviceRevision: read.json().device.revision, choice: 'local' }) });
      expect(res.statusCode).toBe(200);
    },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;

/** Captures the `result-rejected` lines (#1469): each refused submit writes one, on stdout like `rating-unchanged`. */
function rejectedLines(): () => unknown[] {
  const lines: string[] = [];
  vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(' ')); });
  return () => lines.filter(l => l.startsWith('{')).map(l => JSON.parse(l) as { event?: string }).filter(l => l.event === 'result-rejected');
}

/** Opens a bracket for the account: a tournament ticket names one (#1497). */
async function bracketOf(r: Rig, a: Account): Promise<string> {
  const res = await r.post(a, ROUTES.tournamentBracket.path, { format: 'single', players: 4 });
  expect(res.statusCode).toBe(201);
  return (res.json() as { bracketId: string }).bracketId;
}

/**
 * Issues a ticket for a recorded fixture; a local one then gets its start mark (#2706, unless `mark` is false) and lets the
 * match's wall time pass (`matchMs`), so its recorded log is not too fast.
 */
async function issue(r: Rig, a: Account, fx: ConformanceFixture, mark = true) {
  r.setSeed(fx.seed);
  const res = await r.post(a, TICKETS, fx.rules.mode === 'tournament' ? { ...request(fx), bracketId: await bracketOf(r, a) } : request(fx));
  expect(res.statusCode).toBe(201);
  if (fx.rules.mode !== 'online') {
    if (!mark) { r.advance(matchMs(fx)); return res.json() as { id: string; side: 0 | 1; seed?: number; rules: Record<string, unknown>; initialFrame: number; version: string; expiresAt: number }; }
    expect((await r.post(a, startUrl((res.json() as { id: string }).id), {})).statusCode).toBe(200);
    r.advance(matchMs(fx));
  }
  return res.json() as { id: string; side: 0 | 1; seed?: number; rules: Record<string, unknown>; initialFrame: number; version: string; expiresAt: number };
}

describe('match tickets: switch', () => {
  it('answers 404 on all three routes while MATCH_VERIFY is off', async () => {
    for (const matches of [null, { enabled: false }] as const) {
      const r = await setup(matches);
      const a = await r.account('off');
      for (const url of [TICKETS, joinUrl('x'.repeat(22)), resultUrl('x'.repeat(22))]) {
        const res = await r.post(a, url, {});
        expect(res.statusCode, url).toBe(404);
        expect(res.json()).toEqual({ message: `Route POST:${url} not found`, error: 'Not Found', statusCode: 404 });
        expect(res.headers['cache-control']).toBeUndefined();
        expect(res.headers['retry-after']).toBeUndefined();
      }
    }
  });

  it('requires a session, a device and the CSRF header when on', async () => {
    const r = await setup();
    const a = await r.account('auth');
    const fx = fixtureOf('bot-hard-win');
    for (const headers of [{ origin }, { origin, authorization: a.headers.authorization! }, { ...a.headers, 'x-csrf-token': '' }]) {
      const res = await r.app.inject({ method: 'POST', url: TICKETS, headers, payload: request(fx) });
      expect([401, 403], JSON.stringify(headers)).toContain(res.statusCode);
    }
    const ok = await r.post(a, TICKETS, request(fx));
    expect(ok.statusCode).toBe(201);
    expect(ok.headers['cache-control']).toBe('no-store');
  });
});

describe('match tickets: issue', () => {
  // #1586: an API request cannot prove which button was pressed; it proves admission to the running event with its exact rules.
  describe('weekly event admission', () => {
    const NOW = 10_000_000;
    const identity = (e: { weekId: string; eventId: string }) => ({ kind: 'event', catalogVersion: 2, weekId: e.weekId, eventId: e.eventId });
    const withEvent = (fx: ConformanceFixture, e = weeklyEventAt(NOW), over: Record<string, unknown> = {}) => {
      const base = request(fx);
      return { ...base, rules: { ...base.rules, custom: { ...e.rules }, turbo: false, setsMode: 1 }, event: identity(e), ...over };
    };

    it('admits a bot ticket with the running event and its exact rules and echoes the identity', async () => {
      const r = await setup(), a = await r.account('ev1');
      const ev = weeklyEventAt(NOW);
      const res = await r.post(a, TICKETS, withEvent(fixtureOf('bot-hard-win')));
      expect(res.statusCode).toBe(201);
      expect(res.json().event).toEqual(identity(ev));
    });

    it('refuses the running event with default rules or with Turbo on: event-unavailable', async () => {
      const r = await setup(), a = await r.account('ev2');
      const fx = fixtureOf('bot-hard-win'), ev = weeklyEventAt(NOW);
      const wrongRules = { ...request(fx), event: identity(ev) };
      const turbo = withEvent(fx, ev, { rules: { ...withEvent(fx).rules, turbo: true } });
      for (const body of [wrongRules, turbo]) {
        const res = await r.post(a, TICKETS, body);
        expect(res.statusCode).toBe(400);
        expect(res.json()).toEqual({ error: 'event-unavailable' });
      }
    });

    it('refuses the running event with its exact rules but sets mode 3 or 5: event-unavailable', async () => {
      const r = await setup(), a = await r.account('ev7');
      const fx = fixtureOf('bot-hard-win'), ev = weeklyEventAt(NOW);
      for (const setsMode of [3, 5]) {
        const res = await r.post(a, TICKETS, withEvent(fx, ev, { rules: { ...withEvent(fx, ev).rules, setsMode } }));
        expect(res.statusCode, `setsMode ${setsMode}`).toBe(400);
        expect(res.json()).toEqual({ error: 'event-unavailable' });
      }
    });

    it('refuses last week\'s event: event-unavailable', async () => {
      const r = await setup(), a = await r.account('ev3');
      const last = weeklyEventAt(NOW - 604_800_000);
      const res = await r.post(a, TICKETS, withEvent(fixtureOf('bot-hard-win'), last));
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'event-unavailable' });
    });

    it('refuses an event on a 2p ticket as invalid-ticket', async () => {
      const r = await setup(), a = await r.account('ev4');
      const fx = fixtureOf('2p-custom-short');
      const res = await r.post(a, TICKETS, { ...request(fx), event: identity(weeklyEventAt(NOW)) });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid-ticket' });
    });

    it('carries the event of an online ticket to the joiner and omits the key without one', async () => {
      const r = await setup(), a = await r.account('ev5'), b = await r.account('ev6');
      const ev = weeklyEventAt(NOW), fx = fixtureOf('online-turbo-bo3');
      const issued = await r.post(a, TICKETS, withEvent(fx, ev));
      expect(issued.statusCode).toBe(201);
      expect(issued.json().event).toEqual(identity(ev));
      const join = await r.post(b, joinUrl(issued.json().id), joinBody());
      expect(join.statusCode).toBe(200);
      expect(join.json().event).toEqual(identity(ev));
      const plain = await r.post(a, TICKETS, request(fixtureOf('bot-hard-win')));
      expect(plain.json()).not.toHaveProperty('event');
    });
  });

  // #2441: from Monday 2026-12-28 00:00 UTC the event is catalogue version 3 with fourteen modes; a week has exactly one version.
  describe('weekly event admission after the switch (#2441)', () => {
    const WEEK = 604_800_000, SWITCH = Date.UTC(2026, 11, 28);
    const identity = (e: { catalogVersion: number; weekId: string; eventId: string }) => ({ kind: 'event', catalogVersion: e.catalogVersion, weekId: e.weekId, eventId: e.eventId });
    const withEvent = (fx: ConformanceFixture, e: ReturnType<typeof weeklyEventAt>, over: Record<string, unknown> = {}) => {
      const base = request(fx);
      return { ...base, rules: { ...base.rules, custom: { ...e.rules }, turbo: false, setsMode: 1 }, event: identity(e), ...over };
    };
    /** A rig whose clock stands Wednesday noon of `week` (the setup clock starts at 10_000_000). */
    async function at(week: ReturnType<typeof weeklyEventAt>) {
      const r = await setup();
      r.advance(week.startsAt + 2.5 * 86_400_000 - 10_000_000);
      return r;
    }
    const NEW_MODES = ['heat-up', 'blitz', 'giants', 'ants', 'trampoline', 'moon-wall', 'smash-court', 'rubber-ball'] as const;
    const weekOf = (id: string) => Array.from({ length: 14 }, (_, i) => weeklyEventAt(SWITCH + i * WEEK)).find(e => e.eventId === id)!;

    it.each(NEW_MODES)('%s: a bot ticket and an online ticket with exactly the mode\'s rules, version 3, are admitted; one changed rule is not', async id => {
      const ev = weekOf(id), r = await at(ev), a = await r.account(`m-${id}`);
      expect(ev.catalogVersion).toBe(3);
      const bot = await r.post(a, TICKETS, withEvent(fixtureOf('bot-hard-win'), ev));
      expect(bot.statusCode, bot.body).toBe(201);
      expect(bot.json().event).toEqual({ kind: 'event', catalogVersion: 3, weekId: ev.weekId, eventId: id });
      const online = await r.post(a, TICKETS, withEvent(fixtureOf('online-turbo-bo3'), ev));
      expect(online.statusCode, online.body).toBe(201);
      expect(online.json().event).toEqual(identity(ev));
      const base = withEvent(fixtureOf('bot-hard-win'), ev);
      const changed = { ...base, rules: { ...base.rules, custom: { ...base.rules.custom, points: 21 } } };
      const refused = await r.post(a, TICKETS, changed);
      expect(refused.statusCode).toBe(400);
      expect(refused.json()).toEqual({ error: 'event-unavailable' });
    });

    it('refuses the identity of the other version for the same week: invalid-ticket, as every identity that is not scheduled', async () => {
      const ev = weekOf('giants'), r = await at(ev), a = await r.account('v-other');
      for (const catalogVersion of [2, 1, 4]) {
        const res = await r.post(a, TICKETS, withEvent(fixtureOf('bot-hard-win'), ev, { event: { ...identity(ev), catalogVersion } }));
        expect(res.statusCode, `version ${catalogVersion}`).toBe(400);
        expect(res.json()).toEqual({ error: 'invalid-ticket' });
      }
    });

    it('refuses version 3 for the last week before the switch and admits version 2 there', async () => {
      const last = weeklyEventAt(SWITCH - 1), r = await at(last), a = await r.account('v-before');
      expect(last.catalogVersion).toBe(2);
      const ok = await r.post(a, TICKETS, withEvent(fixtureOf('bot-hard-win'), last));
      expect(ok.statusCode).toBe(201);
      expect(ok.json().event.catalogVersion).toBe(2);
      const res = await r.post(a, TICKETS, withEvent(fixtureOf('bot-hard-win'), last, { event: { ...identity(last), catalogVersion: 3 } }));
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid-ticket' });
    });

    it('refuses the event of the week before when the new week has begun: event-unavailable', async () => {
      const first = weeklyEventAt(SWITCH), r = await setup();
      r.advance(SWITCH + 1000 - 10_000_000);
      const a = await r.account('v-late');
      const res = await r.post(a, TICKETS, withEvent(fixtureOf('bot-hard-win'), weeklyEventAt(SWITCH - 1)));
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'event-unavailable' });
      expect((await r.post(a, TICKETS, withEvent(fixtureOf('bot-hard-win'), first))).statusCode).toBe(201);
    });
  });

  // #1725: a career ticket plays exactly its opponent's record, and only an opponent the profile has reached.
  describe('career admission', () => {
    const SUNNY = CAREER[0]!.opponents[0]!, SECOND = CAREER[0]!.opponents[1]!, BOSS = CAREER[0]!.opponents[4]!;
    /** The ticket request of a career match against `o` for profile p1, as the client builds it (`careerRuleInputs`). */
    const careerRequest = (o: CareerOpponent, over: Record<string, unknown> = {}) => {
      const base = request(fixtureOf('bot-hard-win'));
      return { ...base, rules: { mode: 'bot', custom: { ...o.rules }, turbo: false, setsMode: 1 }, level: o.level, personality: ['classic', o.personality], profileId: 'p1', career: o.id, ...over };
    };
    /** Stores profile p1 with a stats document holding `careerStep` (the save choice of a kept local save). */
    const withStep = async (r: Rig, a: Account, careerStep?: number) => {
      const read = await r.app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
      const local = [
        { key: 'profile:p1', body: { id: 'p1', name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: 1 },
        ...(careerStep === undefined ? [] : [{ key: 'stats:p1', body: { careerStep }, updatedAt: 1 }]),
      ];
      const res = await r.post(a, ROUTES.accountSavesSelect.path, { local, accountRevision: 0, deviceRevision: read.json().device.revision, choice: 'local' });
      expect(res.statusCode).toBe(200);
    };

    it('admits the next opponent with its exact record and echoes the opponent', async () => {
      const r = await setup(), a = await r.account('c1');
      await withStep(r, a);
      const res = await r.post(a, TICKETS, careerRequest(SUNNY));
      expect(res.statusCode).toBe(201);
      expect(res.json()).toMatchObject({ career: 'sunny', rules: { mode: 'bot', level: SUNNY.level, personality: ['classic', SUNNY.personality], turbo: false, setsMode: 1, custom: { ...SUNNY.rules } } });
      const plain = await r.post(a, TICKETS, request(fixtureOf('bot-hard-win')));
      expect(plain.json()).not.toHaveProperty('career');
    });

    it('refuses a locked opponent: career-locked', async () => {
      const r = await setup(), a = await r.account('c2');
      await withStep(r, a);
      const res = await r.post(a, TICKETS, careerRequest(SECOND));
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'career-locked' });
    });

    it('admits beaten opponents and the next one of the stored step, refuses the one after', async () => {
      const r = await setup(), a = await r.account('c3');
      await withStep(r, a, 4);
      for (const o of [SUNNY, SECOND, BOSS]) expect((await r.post(a, TICKETS, careerRequest(o))).statusCode, o.id).toBe(201);
      const after = CAREER[1]!.opponents[0]!;
      expect((await r.post(a, TICKETS, careerRequest(after))).json()).toEqual({ error: 'career-locked' });
    });

    it('refuses an unknown opponent: career-unavailable', async () => {
      const r = await setup(), a = await r.account('c4');
      await withStep(r, a);
      const res = await r.post(a, TICKETS, careerRequest(SUNNY, { career: 'nobody' }));
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'career-unavailable' });
    });

    it('career ticket with a foreign level is refused', async () => {
      const r = await setup(), a = await r.account('c5');
      await withStep(r, a);
      const res = await r.post(a, TICKETS, careerRequest(SUNNY, { level: SUNNY.level + 1 }));
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'career-unavailable' });
    });

    it('career ticket with a foreign personality is refused', async () => {
      const r = await setup(), a = await r.account('c6');
      await withStep(r, a);
      const other = SUNNY.personality === 'wall' ? 'lobber' : 'wall';
      for (const personality of [['classic', other], [SUNNY.personality === 'classic' ? 'wall' : 'classic', SUNNY.personality]]) {
        const res = await r.post(a, TICKETS, careerRequest(SUNNY, { personality }));
        expect(res.json(), JSON.stringify(personality)).toEqual({ error: 'career-unavailable' });
      }
    });

    it('refuses other rules than the record: a custom value, Turbo, three sets', async () => {
      const r = await setup(), a = await r.account('c7');
      await withStep(r, a, 4);
      const base = careerRequest(BOSS).rules;
      for (const rules of [{ ...base, custom: { ...base.custom, points: 21 } }, { ...base, turbo: true }, { ...base, setsMode: 3 }, { ...base, custom: { ...base.custom, on: false } }]) {
        const res = await r.post(a, TICKETS, careerRequest(BOSS, { rules }));
        expect(res.json(), JSON.stringify(rules)).toEqual({ error: 'career-unavailable' });
      }
    });

    it('is not combinable with the weekly event, a bracket, another mode or a ticket without a profile: invalid-ticket', async () => {
      const r = await setup(), a = await r.account('c8');
      await withStep(r, a);
      const ev = weeklyEventAt(10_000_000);
      const tour = request(fixtureOf('tournament-match'));
      for (const body of [
        careerRequest(SUNNY, { event: { kind: 'event', catalogVersion: 2, weekId: ev.weekId, eventId: ev.eventId } }),
        { ...tour, profileId: undefined, profiles: ['p1', null], bracketId: await bracketOf(r, a), career: 'sunny' },
        careerRequest(SUNNY, { mode: '2p', rules: { ...careerRequest(SUNNY).rules, mode: '2p' } }),
        careerRequest(SUNNY, { profileId: undefined }),
        careerRequest(SUNNY, { career: 'Sunny Side' }),
      ]) {
        const res = await r.post(a, TICKETS, body);
        expect(res.json(), JSON.stringify(body).slice(0, 120)).toEqual({ error: 'invalid-ticket' });
      }
    });
  });

  it('issues a local ticket with the stored rules and no seed: the seed comes only with the start mark, the same for every repeat (#2706)', async () => {
    const r = await setup();
    const a = await r.account('issue');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx, false);
    expect(t.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(t).not.toHaveProperty('seed');
    for (let i = 0; i < 2; i++) {
      const marked = await r.post(a, startUrl(t.id), {});
      expect([marked.statusCode, marked.json()]).toEqual([200, { seed: fx.seed }]);
    }
    expect(t).toMatchObject({ side: 0, mode: 'bot', initialFrame: 0, version: CANONICAL_VERSION, rules: { mode: 'bot', turbo: false, setsMode: 1, level: 2, custom: fx.rules.custom } });
    expect(t.expiresAt).toBe(10_000_000 + MATCH_TICKET_TTL_MS);
    expect(t.rules).not.toHaveProperty('ballR');
    expect(t.rules).not.toHaveProperty('maxTouches');
  });

  it('defaults the level to 1, keeps the initial frame and forces ONLINE_LEVEL for online', async () => {
    const r = await setup();
    const a = await r.account('levels');
    const fx = fixtureOf('bot-initial-frame');
    const bot = await r.post(a, TICKETS, { ...request(fx), level: undefined });
    expect(bot.json()).toMatchObject({ initialFrame: 12345, rules: { level: 1 } });
    const online = await r.post(a, TICKETS, { ...request(fixtureOf('online-turbo-bo3')), level: 2 });
    expect(online.statusCode).toBe(201);
    expect(online.json().rules.level).toBe(ONLINE_LEVEL);
  });

  it('refuses custom values outside the allowed choices, even in a recorded fixture (2p-custom-short plays 7 points)', async () => {
    const r = await setup();
    const a = await r.account('choices');
    const res = await r.post(a, TICKETS, request(fixtureOf('2p-custom-short')));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid-ticket' });
  });

  it('answers 409 version-mismatch with the expected version', async () => {
    const r = await setup();
    const a = await r.account('version');
    const res = await r.post(a, TICKETS, { ...request(fixtureOf('bot-hard-win')), version: 'sim-0.economy-0' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'version-mismatch', expected: CANONICAL_VERSION });
  });

  it('answers 400 invalid-ticket for bots mode, a bad custom value, mode mismatch, a bad level, personality or frame', async () => {
    const r = await setup({ limits: { issueJoinPerMinute: 1000 } });
    const a = await r.account('invalid');
    const base = request(fixtureOf('bot-hard-win'));
    const custom = { ...base.rules.custom, points: 3 };
    const bad: unknown[] = [
      { ...base, mode: 'bots', rules: { ...base.rules, mode: 'bots' } },
      { ...base, rules: { ...base.rules, custom } },
      { ...base, rules: { ...base.rules, custom: { ...base.rules.custom, touches: 'x' } } },
      { ...base, rules: { ...base.rules, mode: '2p' } },
      { ...base, mode: 'nope' },
      { ...base, level: 99 },
      { ...base, level: 1.5 },
      // a bot personality (#1724): a known id per side, like the level
      { ...base, personality: ['classic', 'grumpy'] },
      { ...base, personality: ['lobber'] },
      { ...base, personality: 'lobber' },
      { ...base, personality: ['toString', 'classic'] },
      { ...base, initialFrame: -1 },
      { ...base, initialFrame: MATCH_MAX_INITIAL_FRAME + 1 },
      { ...base, profileId: 'bad id!' },
      { ...base, rules: { ...base.rules, setsMode: 2 } },
      // the declared claim: required, strict shape, item-id format only, small
      (({ declared: _d, ...rest }) => rest)(base),
      { ...base, declared: { ...DECLARED, extra: 1 } },
      { ...base, declared: { ...DECLARED, loadout: { ...DECLARED.loadout, skin: 'free text here' } } },
      { ...base, declared: { ...DECLARED, loadout: { ...DECLARED.loadout, parts: Array.from({ length: 17 }, (_, i) => `p${i}`) } } },
      { ...base, declared: { ...DECLARED, loadout: { ...DECLARED.loadout, ball: 'x'.repeat(49) } } },
      { ...base, declared: { ...DECLARED, loadout: { ...DECLARED.loadout, nickname: 'A' } } },
      { ...base, declared: { ...DECLARED, questPeriod: { daily: 'today', weekly: '2026-11-16' } } },
      { ...base, declared: { ...DECLARED, questPeriod: { ...DECLARED.questPeriod, monthly: '2026-11-01' } } },
      'text', null, [],
    ];
    for (const payload of bad) {
      const res = await r.post(a, TICKETS, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid-ticket' });
    }
  });

  it('bounds the initial frame so the sim frame counter of the longest log stays a 31-bit integer; the bound itself is accepted', async () => {
    expect(MATCH_MAX_INITIAL_FRAME + MATCH_LOG_TICKS).toBe(2 ** 31 - 1);
    const r = await setup();
    const a = await r.account('frame-max');
    const res = await r.post(a, TICKETS, { ...request(fixtureOf('bot-hard-win')), initialFrame: MATCH_MAX_INITIAL_FRAME });
    expect(res.statusCode).toBe(201);
    expect(res.json().initialFrame).toBe(MATCH_MAX_INITIAL_FRAME);
  });

  it('binds a profile only when the account\'s synced collection holds it: 400 unknown-profile otherwise, on issue and on join', async () => {
    const r = await setup({ limits: { issueJoinPerMinute: 1000 } });
    const a = await r.account('profile-a'), b = await r.account('profile-b');
    const fx = fixtureOf('online-turbo-bo3');
    const unknown = await r.post(a, TICKETS, { ...request(fx), profileId: 'p1' });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toEqual({ error: 'unknown-profile' });
    await r.addProfile(a, 'p1');
    const issued = await r.post(a, TICKETS, { ...request(fx), profileId: 'p1' });
    expect(issued.statusCode).toBe(201);
    // b's collection does not hold a's profile id
    const join = await r.post(b, joinUrl(issued.json().id), joinBody({ profileId: 'p1' }));
    expect(join.statusCode).toBe(400);
    expect(join.json()).toEqual({ error: 'unknown-profile' });
    await r.addProfile(b, 'p2');
    expect((await r.post(b, joinUrl(issued.json().id), joinBody({ profileId: 'p2' }))).statusCode).toBe(200);
    // without a profile id the ticket binds the account only
    expect((await r.post(a, TICKETS, request(fx))).statusCode).toBe(201);
  });

  it('takes a small body on issue and join: 413 above MATCH_TICKET_BODY_LIMIT', async () => {
    const r = await setup();
    const a = await r.account('small-body');
    const pad = 'x'.repeat(MATCH_TICKET_BODY_LIMIT);
    for (const url of [TICKETS, joinUrl('z'.repeat(22))]) {
      const res = await r.post(a, url, { ...request(fixtureOf('bot-hard-win')), pad });
      expect(res.statusCode, url).toBe(413);
    }
  });

  it('caps open tickets per account at the limit and frees the slot at expiry', async () => {
    const r = await setup({ limits: { maxOpenTickets: 2, issueJoinPerMinute: 1000, issueJoinPerHour: 1000 } });
    const a = await r.account('cap'), b = await r.account('cap-b');
    const body = request(fixtureOf('bot-hard-win'));
    expect((await r.post(a, TICKETS, body)).statusCode).toBe(201);
    expect((await r.post(a, TICKETS, body)).statusCode).toBe(201);
    const refused = await r.post(a, TICKETS, body);
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toEqual({ error: 'too-many-tickets' });
    expect((await r.post(b, TICKETS, body)).statusCode).toBe(201);
    r.advance(MATCH_TICKET_TTL_MS + 1);
    expect((await r.post(a, TICKETS, body)).statusCode).toBe(201);
  });

});

describe('match results: finished response boundary', () => {
  const result = {
    ticketId: 'finished', mode: 'online' as const, version: CANONICAL_VERSION, winner: 0 as const, score: [15, 3] as [number, number], sets: [1, 0] as [number, number],
    setScores: [[15, 3]] as [number, number][], smashes: [0, 0] as [number, number], ticks: 100, playSeconds: 10, checksum: 1,
  };
  const accepted: MatchVerdict = { status: 'accepted', result };
  const cases: { name: string; terminal: CommitResult; code: number; body: unknown }[] = [
    { name: 'accepted', terminal: { kind: 'verdict', verdict: accepted }, code: 200, body: accepted },
    { name: 'pending', terminal: { kind: 'verdict', verdict: { status: 'pending' } }, code: 202, body: { status: 'pending' } },
    ...(['no-finish', 'trailing-frames', 'checksum', 'disagree', 'too-fast', 'contradicts'] as const).map(reason => ({
      name: `rejected ${reason}`, terminal: { kind: 'verdict' as const, verdict: { status: 'rejected' as const, reason } }, code: 422, body: { status: 'rejected', reason },
    })),
    ...(['not-found', 'unjoined', 'used', 'expired'] as const).map((kind, i) => ({
      name: kind, terminal: { kind }, code: [404, 409, 409, 410][i]!, body: { error: ['not-found', 'ticket-unjoined', 'ticket-used', 'ticket-expired'][i] },
    })),
    ...(['version', 'unattested', 'untouched', 'undecided', 'simultaneous', 'diverged', 'interrupted', 'unconfirmed'] as const).map(reason => ({
      name: `void ${reason}`, terminal: { kind: 'void' as const, reason }, code: 409, body: { error: 'ticket-void', reason },
    })),
  ];

  it.each(cases)('preserves status, body and headers for $name', async c => {
    const r = await setup(), a = await r.account('boundary');
    vi.spyOn(r.store.matches, 'commit').mockResolvedValue(c.terminal);
    const res = await r.post(a, resultUrl('finished'), submissionOf(fixtureOf('bot-hard-win')));
    expect(res.statusCode).toBe(c.code);
    expect(res.json()).toEqual(c.body);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.headers['retry-after']).toBeUndefined();
  });

  it.each([
    { name: 'first game', change: { kind: 'rated', before: 1000, after: 1020, games: 1 }, rating: { kind: 'rated', before: null, after: 1020, games: 1, provisional: true } },
    { name: 'provisional', change: { kind: 'rated', before: 1020, after: 1038, games: 2 }, rating: { kind: 'rated', before: 1020, after: 1038, games: 2, provisional: true } },
    { name: 'established', change: { kind: 'rated', before: 1100, after: 1108, games: 10 }, rating: { kind: 'rated', before: 1100, after: 1108, games: 10, provisional: false } },
    { name: 'held', change: { kind: 'unrated' }, rating: { kind: 'unrated' } },
    { name: 'missing step', change: null, rating: undefined },
  ] satisfies { name: string; change: RatingChange | null; rating: unknown }[])('preserves an accepted ranked verdict with $name rating', async c => {
    const r = await setup(), a = await r.account('ranked-boundary');
    const ticket = issuedRow('owner', { id: 'finished', ranked: true, profileId: null, declared: DECLARED, mode: 'online',
      rules: { ...request(fixtureOf('bot-hard-win')).rules, mode: 'online', level: ONLINE_LEVEL },
      seed: 1, initialFrame: 0, version: CANONICAL_VERSION, issuedAt: 0, expiresAt: 1 }, null);
    vi.spyOn(r.store.matches, 'commit').mockResolvedValue({ kind: 'verdict', verdict: accepted });
    vi.spyOn(r.store.matches, 'read').mockResolvedValue(ticket);
    const change = vi.spyOn(r.store.ratings, 'change').mockResolvedValue(c.change);
    const res = await r.post(a, resultUrl('finished'), submissionOf(fixtureOf('bot-hard-win')));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ...accepted, ...(c.rating ? { rating: c.rating } : {}) });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['retry-after']).toBeUndefined();
    expect(change).toHaveBeenCalledWith(expect.objectContaining({ sessionHash: expect.any(String) }), expect.any(String), 'finished');
  });
});

describe('match results: verification of recorded matches', () => {
  const cases = ['bot-hard-win', 'bot-easy-loss', 'tournament-match', 'bot-best-of-five', 'bot-touch-limit-one', 'bot-initial-frame', 'bot-lobber'];
  for (const name of cases) {
    it(`${name}: accepts the recorded log with the fixture's end state`, async () => {
      const r = await setup();
      const a = await r.account(`fx-${name}`);
      const fx = fixtureOf(name);
      const t = await issue(r, a, fx);
      const res = await r.post(a, resultUrl(t.id), submissionOf(fx));
      expect(res.statusCode).toBe(200);
      const v = res.json() as MatchVerdict;
      expect(v.status).toBe('accepted');
      if (v.status !== 'accepted') return;
      const e = fx.expected;
      expect(v.result).toMatchObject({ ticketId: t.id, mode: fx.rules.mode, version: CANONICAL_VERSION, winner: e.winner, score: e.score, sets: e.sets, setScores: e.setScores, smashes: e.smashes, ticks: e.ticks, checksum: checksumOf(fx) });
      expect(typeof v.result.playSeconds).toBe('number');
      expect(res.headers['cache-control']).toBe('no-store');
    });
  }

  it('bot-lobber: the ticket stores the personality; without it the same log plays classic and is rejected (#1724)', async () => {
    const r = await setup();
    const a = await r.account('fx-lobber-classic');
    const fx = fixtureOf('bot-lobber');
    const t = await issue(r, a, fx);
    expect(t.rules.personality).toEqual(['classic', 'lobber']);
    const { personality: _p, ...rules } = fx.rules;
    const plain = await issue(r, a, { ...fx, rules });
    expect(plain.rules).not.toHaveProperty('personality');
    const res = await r.post(a, resultUrl(plain.id), submissionOf(fx));
    expect(res.statusCode).toBe(422);
    expect((res.json() as MatchVerdict).status).toBe('rejected');
  });

  it('rejects a tampered log: checksum, no-finish or trailing-frames, and closes the ticket', async () => {
    const r = await setup();
    const a = await r.account('tamper');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const frames = decodeFrames(fx.frames).map((p, i) => (i >= 300 && i < 700 ? ([{ ...p[0], left: !p[0].left, right: !p[0].right }, p[1]] as const) : p));
    const res = await r.post(a, resultUrl(t.id), { ...logOf(frames), checksum: checksumOf(fx) });
    expect(res.statusCode).toBe(422);
    expect(res.json().status).toBe('rejected');
    expect(['checksum', 'no-finish', 'trailing-frames']).toContain(res.json().reason);
    const again = await r.post(a, resultUrl(t.id), submissionOf(fx));
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'ticket-used' });
  });

  it('rejects a wrong claimed checksum with reason checksum', async () => {
    const r = await setup();
    const a = await r.account('wrong-sum');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const res = await r.post(a, resultUrl(t.id), { ...submissionOf(fx), checksum: (checksumOf(fx) ^ 1) >>> 0 });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'checksum' });
    // the same wrong submission replays the stored verdict
    const same = await r.post(a, resultUrl(t.id), { ...submissionOf(fx), checksum: (checksumOf(fx) ^ 1) >>> 0 });
    expect(same.statusCode).toBe(422);
    expect(same.json()).toEqual({ status: 'rejected', reason: 'checksum' });
  });

  it('rejects a truncated log with reason no-finish', async () => {
    const rejected = rejectedLines();
    const r = await setup();
    const a = await r.account('truncated');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const res = await r.post(a, resultUrl(t.id), { ...logOf(decodeFrames(fx.frames).slice(0, 5000)), checksum: checksumOf(fx) });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'no-finish' });
    expect(rejected()).toEqual([{ event: 'result-rejected', ticket: t.id, seat: 0, reason: 'no-finish' }]);
  });

  it('rejects frames after the game over with reason trailing-frames', async () => {
    const rejected = rejectedLines();
    const r = await setup();
    const a = await r.account('trailing');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const frames = [...decodeFrames(fx.frames), ...Array.from({ length: 30 }, () => [IDLE, IDLE] as const)];
    const res = await r.post(a, resultUrl(t.id), { ...logOf(frames), checksum: checksumOf(fx) });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'trailing-frames' });
    expect(rejected()).toEqual([{ event: 'result-rejected', ticket: t.id, seat: 0, reason: 'trailing-frames' }]);
  });

  it('answers a repeated submit of the same log with the same 200 verdict and re-simulates once', async () => {
    const r = await setup();
    const a = await r.account('idempotent');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const first = await r.post(a, resultUrl(t.id), submissionOf(fx));
    const second = await r.post(a, resultUrl(t.id), submissionOf(fx));
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    expect(r.resimCalls()).toBe(1);
  });

  it('answers a different log after settlement with 409 ticket-used', async () => {
    const r = await setup();
    const a = await r.account('used');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    expect((await r.post(a, resultUrl(t.id), submissionOf(fx))).statusCode).toBe(200);
    const other = await r.post(a, resultUrl(t.id), { ...logOf(decodeFrames(fx.frames).slice(0, 100)), checksum: 0 });
    expect(other.statusCode).toBe(409);
    expect(other.json()).toEqual({ error: 'ticket-used' });
  });
});

describe('match results: limits are checked before any re-simulation', () => {
  async function open(r: Rig, a: Account) {
    return issue(r, a, fixtureOf('bot-hard-win'));
  }
  async function expectStillOpen(r: Rig, a: Account, id: string) {
    const fx = fixtureOf('bot-hard-win');
    expect((await r.post(a, resultUrl(id), submissionOf(fx))).statusCode).toBe(200);
    expect(r.resimCalls()).toBe(1);
  }

  it('answers 413 log-too-large for a body over the byte limit', async () => {
    const r = await setup();
    const a = await r.account('big');
    const t = await open(r, a);
    const res = await r.post(a, resultUrl(t.id), { length: 100, body: 'x'.repeat(MATCH_LOG_BYTES + 1), checksum: 0 });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ error: 'log-too-large' });
    expect(r.resimCalls()).toBe(0);
    await expectStillOpen(r, a, t.id);
  });

  it('counts bytes, not characters', async () => {
    const r = await setup();
    const a = await r.account('multibyte');
    const t = await open(r, a);
    const res = await r.post(a, resultUrl(t.id), { length: 100, body: 'ü'.repeat(MATCH_LOG_BYTES / 2 + 1), checksum: 0 });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ error: 'log-too-large' });
    expect(r.resimCalls()).toBe(0);
  });

  it('answers 413 log-too-long for a length over the tick cap', async () => {
    const r = await setup();
    const a = await r.account('long');
    const t = await open(r, a);
    expect(MATCH_LOG_TICKS).toBe(MAX_TICKS);
    const res = await r.post(a, resultUrl(t.id), { length: MATCH_LOG_TICKS + 1, body: 'x', checksum: 0 });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ error: 'log-too-long' });
    expect(r.resimCalls()).toBe(0);
    await expectStillOpen(r, a, t.id);
  });

  it('answers 400 invalid-log for malformed shapes and bodies', async () => {
    const r = await setup({ limits: { submitPerMinute: 1000 } });
    const a = await r.account('malformed');
    const t = await open(r, a);
    const good = submissionOf(fixtureOf('bot-hard-win'));
    const bad: unknown[] = [
      { ...good, body: 5 }, { ...good, length: 'x' }, { ...good, length: 0 }, { ...good, length: 1.5 },
      { ...good, checksum: -1 }, { ...good, checksum: 2 ** 32 }, { ...good, checksum: 'x' }, { length: good.length, body: good.body },
      { ...good, body: '%%%not-a-body%%%' }, { ...good, length: good.length + 1 }, 'text', null,
    ];
    for (const payload of bad) {
      const res = await r.post(a, resultUrl(t.id), payload);
      expect(res.statusCode, JSON.stringify(payload).slice(0, 80)).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid-log' });
    }
    expect(r.resimCalls()).toBe(0);
    expect(r.digestCalls()).toBe(0);
    await expectStillOpen(r, a, t.id);
  });

  it('refuses the inputs of the playtest moves on a ticket without them (#2982)', async () => {
    const r = await setup({ limits: { submitPerMinute: 1000 } }), a = await r.account('no-moves'), t = await open(r, a);
    const fx = fixtureOf('bot-hard-win'), frames = decodeFrames(fx.frames);
    for (const move of [{ crouch: true }, { dive: true }]) {
      const forged = frames.map((p, i) => (i === 10 ? [{ ...p[0], ...move }, p[1]] : p)) as typeof frames;
      const res = await r.post(a, resultUrl(t.id), { ...logOf(forged), checksum: checksumOf(fx) });
      expect([res.statusCode, res.json()], JSON.stringify(move)).toEqual([400, { error: 'invalid-log' }]);
    }
    expect(r.resimCalls()).toBe(0);
  });

  it('refuses analog input outside the live range (axis beyond ±1, dragX beyond ±10,000 px) as invalid-log before any expansion', async () => {
    const r = await setup({ limits: { submitPerMinute: 1000 } });
    const a = await r.account('live-range');
    const t = await open(r, a);
    const fx = fixtureOf('bot-hard-win'), frames = decodeFrames(fx.frames);
    // On the stored-replay grid (|units| ≤ 2^24), never sampled by input/sample.ts.
    for (const extreme of [{ axis: 2 }, { axis: -1 - 1 / 1024 }, { dragX: 10_001 }, { dragX: 2 ** 24 }]) {
      const forged = frames.map((p, i) => (i === 10 ? [{ ...p[0], ...extreme }, p[1]] : p)) as typeof frames;
      const res = await r.post(a, resultUrl(t.id), { ...logOf(forged), checksum: checksumOf(fx) });
      expect(res.statusCode, JSON.stringify(extreme)).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid-log' });
    }
    expect(r.digestCalls()).toBe(0);
    expect(r.resimCalls()).toBe(0);
    await expectStillOpen(r, a, t.id);
  });
});

describe('match results: the ticket state answers before the log is expanded', () => {
  // `=*648000` is a 9-byte body of the longest legal log: expanding and hashing it is the costly part.
  const maximal = { body: `=*${MATCH_LOG_TICKS}`, length: MATCH_LOG_TICKS, checksum: 0 };

  it('does no expansion for an unknown ticket, another account\'s ticket, an unjoined, expired or void one', async () => {
    const r = await setup({ limits: { submitPerMinute: 1000 } });
    const a = await r.account('cheap-a'), b = await r.account('cheap-b');
    const bot = await issue(r, a, fixtureOf('bot-hard-win'));
    const online = await issue(r, a, fixtureOf('online-turbo-bo3'));
    const cases: [string, Account, number, object][] = [
      ['z'.repeat(22), a, 404, { error: 'not-found' }],
      [bot.id, b, 404, { error: 'not-found' }],
      [online.id, a, 409, { error: 'ticket-unjoined' }],
    ];
    for (const [id, who, code, body] of cases) {
      const res = await r.post(who, resultUrl(id), maximal);
      expect(res.statusCode, id).toBe(code);
      expect(res.body).toBe(JSON.stringify(body));
    }
    r.advance(MATCH_TICKET_TTL_MS + 1);
    const expired = await r.post(a, resultUrl(bot.id), maximal);
    expect(expired.statusCode).toBe(410);
    expect(r.digestCalls()).toBe(0);
    expect(r.resimCalls()).toBe(0);
  });

  it('refuses an over-long log on fresh local and just-joined online tickets before any expansion', async () => {
    const rejected = rejectedLines();
    const r = await setup();
    const a = await r.account('fresh-a'), b = await r.account('fresh-b');
    const online = await issue(r, a, fixtureOf('online-turbo-bo3'));
    r.advance(60_000); // issuedAt would allow this log, joinedAt must not.
    const local = await r.post(a, TICKETS, request(fixtureOf('bot-hard-win')));
    expect((await r.post(b, joinUrl(online.id), joinBody())).statusCode).toBe(200);
    for (const id of [local.json().id, online.id]) {
      const res = await r.post(a, resultUrl(id), { body: '=*1000', length: 1000, checksum: 0 });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ status: 'rejected', reason: 'too-fast' });
    }
    expect(r.digestCalls()).toBe(0);
    expect(r.resimCalls()).toBe(0);
    expect(rejected()).toHaveLength(2);
    const status = await r.app.inject({ method: 'GET', url: ROUTES.matchStatus.path.replace(':id', local.json().id), headers: a.headers });
    expect(status.json()).toMatchObject({ status: 'rejected' });
  });

  it('refuses an over-long log even while the verifier slot is occupied', async () => {
    const r = await setup({ limits: { maxVerifying: 1, maxQueued: 0 } });
    const a = await r.account('early-a'), b = await r.account('early-b');
    const fx = fixtureOf('bot-hard-win');
    const ta = await issue(r, a, fx);
    const tb = await r.post(b, TICKETS, request(fx));
    r.stall(true);
    const running = r.post(a, resultUrl(ta.id), submissionOf(fx));
    await vi.waitFor(() => expect(r.resimCalls()).toBe(1));
    const refused = await r.post(b, resultUrl(tb.json().id), maximal);
    r.stall(false);
    await running;
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual({ status: 'rejected', reason: 'too-fast' });
    expect(r.digestCalls()).toBe(1);
    expect(r.resimCalls()).toBe(1);
  });

  it('expands a live ticket\'s log once inside the bounded verifier: 503 verifier-busy costs no expansion either', async () => {
    const r = await setup({ limits: { maxVerifying: 1, maxQueued: 0 } });
    const a = await r.account('queue-a'), b = await r.account('queue-b');
    const fx = fixtureOf('bot-hard-win');
    const ta = await issue(r, a, fx), tb = await issue(r, b, fx);
    r.stall(true);
    const running = r.post(a, resultUrl(ta.id), submissionOf(fx));
    await vi.waitFor(() => expect(r.resimCalls()).toBe(1));
    expect(r.digestCalls()).toBe(1);
    const busy = await r.post(b, resultUrl(tb.id), submissionOf(fx));
    expect(busy.statusCode).toBe(503);
    expect(r.digestCalls()).toBe(1);
    r.stall(false);
    await running;
  });
});

describe('match results: ticket access', () => {
  it('answers 404 not-found to an account that holds no seat, and for an unknown ticket', async () => {
    const r = await setup();
    const a = await r.account('owner'), b = await r.account('stranger');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    for (const id of [t.id, 'z'.repeat(22)]) {
      const res = await r.post(b, resultUrl(id), submissionOf(fx));
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'not-found' });
    }
    expect(r.resimCalls()).toBe(0);
  });

  it('answers 410 ticket-expired after the TTL', async () => {
    const r = await setup();
    const a = await r.account('expired');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    r.advance(MATCH_TICKET_TTL_MS + 1);
    const res = await r.post(a, resultUrl(t.id), submissionOf(fx));
    expect(res.statusCode).toBe(410);
    expect(res.json()).toEqual({ error: 'ticket-expired' });
    expect(r.resimCalls()).toBe(0);
  });

  it('voids an open ticket after a deploy changed the canonical version: 409 ticket-void, no rejection, no expansion, slot freed', async () => {
    // A deploy that bumps CANONICAL_VERSION: this server bundles one sim and cannot verify a log of the old one.
    const r = await setup({ version: 'sim-0.economy-0', limits: { maxOpenTickets: 1 } });
    const a = await r.account('old-version');
    const fx = fixtureOf('bot-hard-win');
    r.setSeed(fx.seed);
    const issued = await r.post(a, TICKETS, { ...request(fx), version: 'sim-0.economy-0' });
    expect(issued.statusCode).toBe(201);
    const current = await r.build({ limits: { maxOpenTickets: 1 } });
    const submit = () => current.inject({ method: 'POST', url: resultUrl(issued.json().id), headers: a.headers, payload: submissionOf(fx) });
    for (let i = 0; i < 2; i++) {
      const res = await submit();
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: 'ticket-void', reason: 'version' });
    }
    expect(r.digestCalls()).toBe(0);
    expect(r.resimCalls()).toBe(0);
    // void frees the open-ticket slot (the store contract checks that no digest and no rejection is kept)
    const next = await current.inject({ method: 'POST', url: TICKETS, headers: a.headers, payload: request(fx) });
    expect(next.statusCode).toBe(201);
  });
});

describe('match tickets: start mark and release (#2706)', () => {
  const statusUrl = (id: string) => routePath(ROUTES.matchStatus.path, { id });

  it('releases an unmarked local ticket: 204, it reads void released, and a log for it answers 409 ticket-void without expansion', async () => {
    const r = await setup();
    const a = await r.account('release');
    const fx = fixtureOf('bot-hard-win'), t = await issue(r, a, fx, false);
    for (let i = 0; i < 2; i++) expect((await r.post(a, releaseUrl(t.id), {})).statusCode).toBe(204);
    expect((await r.app.inject({ method: 'GET', url: statusUrl(t.id), headers: a.headers })).json()).toEqual({ status: 'void', reason: 'released' });
    const res = await r.post(a, resultUrl(t.id), submissionOf(fx));
    expect([res.statusCode, res.json()]).toEqual([409, { error: 'ticket-void', reason: 'released' }]);
    expect(r.resimCalls()).toBe(0);
    expect((await r.post(a, startUrl(t.id), {})).json()).toEqual({ error: 'ticket-closed' });
  });

  it('refuses to release a ticket after its start mark: 409 ticket-started, and its log still settles', async () => {
    const r = await setup();
    const a = await r.account('started');
    const fx = fixtureOf('bot-hard-win'), t = await issue(r, a, fx);
    expect((await r.post(a, startUrl(t.id), {})).statusCode).toBe(200);   // a repeat keeps the first mark
    const refused = await r.post(a, releaseUrl(t.id), {});
    expect([refused.statusCode, refused.json()]).toEqual([409, { error: 'ticket-started' }]);
    expect((await r.post(a, resultUrl(t.id), submissionOf(fx))).statusCode).toBe(200);
    expect((await r.post(a, releaseUrl(t.id), {})).json()).toEqual({ error: 'ticket-closed' });
  });

  it('2787 after a deploy a start mark gives no seed: 409 ticket-closed, and the ticket reads void version', async () => {
    const r = await setup({ version: 'sim-0.economy-0' });
    const a = await r.account('start-old-version');
    const issued = await r.post(a, TICKETS, { ...request(fixtureOf('bot-hard-win')), version: 'sim-0.economy-0' });
    expect(issued.statusCode).toBe(201);
    const id = (issued.json() as { id: string }).id, current = await r.build({});
    for (let i = 0; i < 2; i++) {
      const res = await current.inject({ method: 'POST', url: startUrl(id), headers: a.headers, payload: {} });
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'ticket-closed' }]);
    }
    expect((await current.inject({ method: 'GET', url: statusUrl(id), headers: a.headers })).json()).toEqual({ status: 'void', reason: 'version' });
  });

  it('answers 404 to another account and an unknown id, and 409 ticket-online for an online ticket', async () => {
    const r = await setup();
    const a = await r.account('holder'), b = await r.account('other');
    const t = await issue(r, a, fixtureOf('bot-hard-win')), online = await issue(r, a, fixtureOf('online-turbo-bo3'));
    for (const url of [startUrl(t.id), releaseUrl(t.id)]) expect([(await r.post(b, url, {})).statusCode]).toEqual([404]);
    for (const url of [startUrl('z'.repeat(22)), releaseUrl('bad id')]) expect((await r.post(a, url, {})).statusCode).toBe(404);
    for (const url of [startUrl(online.id), releaseUrl(online.id)]) expect((await r.post(a, url, {})).json()).toEqual({ error: 'ticket-online' });
    expect((await r.app.inject({ method: 'GET', url: statusUrl(t.id), headers: a.headers })).json()).toMatchObject({ status: 'open' });
  });

  it('rejects a log of an unmarked ticket as too fast before any expansion, however long the ticket was open', async () => {
    const r = await setup();
    const a = await r.account('unmarked');
    const fx = fixtureOf('bot-hard-win'), t = await issue(r, a, fx, false);
    r.advance(MATCH_TICKET_TTL_MS / 2);
    const res = await r.post(a, resultUrl(t.id), submissionOf(fx));
    expect([res.statusCode, res.json()]).toEqual([422, { status: 'rejected', reason: 'too-fast' }]);
    expect(r.resimCalls()).toBe(0);
    expect((await r.post(a, releaseUrl(t.id), {})).json()).toEqual({ error: 'ticket-closed' });
  });

  it('rejects a log whose start mark came less than its play time before it, and takes it once that time has passed', async () => {
    const r = await setup();
    const a = await r.account('late-mark');
    const fx = fixtureOf('bot-hard-win'), late = await issue(r, a, fx, false), onTime = await issue(r, a, fx, false);
    // Marked after the match: the log's ticks need more wall time than passed since the mark.
    for (const t of [late, onTime]) expect((await r.post(a, startUrl(t.id), {})).statusCode).toBe(200);
    const tolerance = DEFAULT_ENDINGS.allowanceTicks * 1000 / 60;
    r.advance(matchMs(fx) / DEFAULT_ENDINGS.rateSlack - tolerance - 1_000);
    expect((await r.post(a, resultUrl(late.id), submissionOf(fx))).json()).toEqual({ status: 'rejected', reason: 'too-fast' });
    r.advance(tolerance + 2_000);
    expect((await r.post(a, resultUrl(onTime.id), submissionOf(fx))).json()).toMatchObject({ status: 'accepted' });
  });

  it('admits 10 marks and releases a minute in their own family (m:sr), and a ticket issue still goes through', async () => {
    const r = await setup();
    const a = await r.account('mark-budget');
    const t = await issue(r, a, fixtureOf('bot-hard-win'));
    for (let i = 0; i < 10; i++) expect((await r.post(a, i % 2 ? releaseUrl(t.id) : startUrl(t.id), {})).statusCode, `call ${i}`).not.toBe(429);
    expect((await r.post(a, startUrl(t.id), {})).statusCode).toBe(429);
    expect((await r.post(a, TICKETS, request(fixtureOf('bot-hard-win')))).statusCode).toBe(201);
    r.advance(60_000);
    expect((await r.post(a, startUrl(t.id), {})).statusCode).toBe(200);
  });

  it('checks the wire: a local ticket needs no seed, an online one does, and the start answer is exactly { seed }', async () => {
    const r = await setup();
    const a = await r.account('wire');
    const local = await issue(r, a, fixtureOf('bot-hard-win'), false), online = await issue(r, a, fixtureOf('online-turbo-bo3'));
    expect(isMatchTicket(local)).toBe(true);
    expect(online).toHaveProperty('seed');
    const { seed: _seed, ...unseeded } = online;
    expect(isMatchTicket(unseeded), 'an online ticket without its seed').toBe(false);
    const marked = (await r.post(a, startUrl(local.id), {})).json() as unknown;
    expect(isMatchStartReply(marked)).toBe(true);
    for (const bad of [{}, { seed: -1 }, { seed: 1, extra: 1 }, { seed: 1.5 }]) expect(isMatchStartReply(bad), JSON.stringify(bad)).toBe(false);
  });

  it('frees the open-ticket slot of a released ticket', async () => {
    const r = await setup({ limits: { maxOpenTickets: 1 } });
    const a = await r.account('release-cap');
    const body = request(fixtureOf('bot-hard-win'));
    const first = await r.post(a, TICKETS, body);
    expect((await r.post(a, TICKETS, body)).statusCode).toBe(429);
    expect((await r.post(a, releaseUrl((first.json() as { id: string }).id), {})).statusCode).toBe(204);
    expect((await r.post(a, TICKETS, body)).statusCode).toBe(201);
  });
});

describe('match tickets: online seats', () => {
  const fx = () => fixtureOf('online-turbo-bo3');

  it('returns each seat its declared claim, keeps it unchanged on a repeat, and refuses a join without a valid one', async () => {
    const r = await setup({ limits: { issueJoinPerMinute: 1000 } });
    const a = await r.account('decl-a'), b = await r.account('decl-b');
    const t = await issue(r, a, fx());
    expect(t).toMatchObject({ declared: DECLARED });
    const other = { ...DECLARED, loadout: { ...DECLARED.loadout, skin: 'spiky' } };
    const join = await r.post(b, joinUrl(t.id), joinBody({ declared: other }));
    expect(join.json()).toMatchObject({ side: 1, declared: other });
    const repeat = await r.post(b, joinUrl(t.id), joinBody({ declared: DECLARED }));
    expect(repeat.json()).toMatchObject({ side: 1, declared: other });
    for (const bad of [joinBody({ declared: undefined }), joinBody({ declared: { ...DECLARED, loadout: { ...DECLARED.loadout, parts: ['a b'] } } })]) {
      const res = await r.post(b, joinUrl(t.id), bad);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid-join' });
    }
  });

  it('voids a ticket of another version on join: 409 ticket-void, never seated', async () => {
    const r = await setup({ version: 'sim-0.economy-0' });
    const a = await r.account('stale-host'), b = await r.account('stale-guest');
    r.setSeed(fx().seed);
    const issued = await r.post(a, TICKETS, { ...request(fx()), version: 'sim-0.economy-0' });
    const current = await r.build({});
    for (let i = 0; i < 2; i++) {
      const res = await current.inject({ method: 'POST', url: joinUrl(issued.json().id), headers: b.headers, payload: joinBody() });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: 'ticket-void', reason: 'version' });
    }
    // the issuer's submit sees the same void, not ticket-unjoined
    const sub = await current.inject({ method: 'POST', url: resultUrl(issued.json().id), headers: a.headers, payload: submissionOf(fx()) });
    expect(sub.json()).toEqual({ error: 'ticket-void', reason: 'version' });
  });

  it('lets a second account join seat 1, idempotently, and refuses the issuer and a third account', async () => {
    const r = await setup();
    const a = await r.account('host'), b = await r.account('guest'), c = await r.account('third');
    const t = await issue(r, a, fx());
    const join = await r.post(b, joinUrl(t.id), joinBody());
    expect(join.statusCode).toBe(200);
    expect(join.json()).toMatchObject({ id: t.id, side: 1, mode: 'online', seed: fx().seed, version: CANONICAL_VERSION });
    const again = await r.post(b, joinUrl(t.id), joinBody());
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(join.json());
    const own = await r.post(a, joinUrl(t.id), joinBody());
    expect(own.statusCode).toBe(409);
    expect(own.json()).toEqual({ error: 'same-account' });
    const late = await r.post(c, joinUrl(t.id), joinBody());
    expect(late.statusCode).toBe(409);
    expect(late.json()).toEqual({ error: 'ticket-taken' });
  });

  it('2370 confirms a hello public id only for the account in the other seat; a foreign, unknown or own id is not confirmed', async () => {
    const r = await setup();
    const a = await r.account('pid-host'), b = await r.account('pid-guest'), c = await r.account('pid-third');
    const publicIdOf = async (who: Account, profileId: string): Promise<string> => {
      await r.addProfile(who, profileId);
      const res = await r.app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: { ...who.headers, 'content-type': 'application/json' },
        payload: JSON.stringify({ profileId, name: 'Pid', country: 'DE', chosen: true }) });
      expect(res.statusCode).toBe(200);
      return (res.json() as { publicId: string }).publicId;
    };
    const [pa, pb, pc] = [await publicIdOf(a, 'pa'), await publicIdOf(b, 'pb'), await publicIdOf(c, 'pc')];
    const check = (who: Account, id: string, publicId: unknown) => r.post(who, routePath(ROUTES.matchPublicId.path, { id }), { publicId });
    const t = await issue(r, a, fx());
    // Before the join seat 1 holds no account: nothing to confirm.
    expect((await check(a, t.id, pb)).json()).toEqual({ confirmed: false });
    expect((await r.post(b, joinUrl(t.id), joinBody())).statusCode).toBe(200);
    expect((await check(a, t.id, pb)).json()).toEqual({ confirmed: true });
    expect((await check(b, t.id, pa)).json()).toEqual({ confirmed: true });
    // A foreign id (a third account's), an unknown one and the asking seat's own id are not the other seat's.
    for (const id of [pc, 'Q'.repeat(22), pa]) expect((await check(a, t.id, id)).json()).toEqual({ confirmed: false });
    // Only a seat may ask; a malformed id is refused.
    expect((await check(c, t.id, pa)).statusCode).toBe(404);
    expect((await check(a, 'z'.repeat(22), pb)).statusCode).toBe(404);
    const bad = await check(a, t.id, 'short');
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'invalid-public-id-check' });
    // 2475: an unknown top-level key next to a valid id is refused the same way.
    const extra = await r.post(a, routePath(ROUTES.matchPublicId.path, { id: t.id }), { publicId: pb, extra: 1 });
    expect(extra.statusCode).toBe(400);
    expect(extra.json()).toEqual({ error: 'invalid-public-id-check' });
    // A local ticket has no other account: its own id is not confirmed for "the other seat".
    const bot = await issue(r, a, fixtureOf('bot-hard-win'));
    expect((await check(a, bot.id, pa)).json()).toEqual({ confirmed: false });
  });

  it('refuses joins of unknown, non-online, expired or version-mismatched tickets', async () => {
    const r = await setup();
    const a = await r.account('host2'), b = await r.account('guest2');
    const bot = await issue(r, a, fixtureOf('bot-hard-win'));
    for (const id of [bot.id, 'z'.repeat(22)]) {
      const res = await r.post(b, joinUrl(id), joinBody());
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'not-found' });
    }
    const t = await issue(r, a, fx());
    const wrong = await r.post(b, joinUrl(t.id), joinBody({ version: 'sim-0.economy-0' }));
    expect(wrong.statusCode).toBe(409);
    expect(wrong.json()).toEqual({ error: 'version-mismatch', expected: CANONICAL_VERSION });
    expect((await r.post(b, joinUrl(t.id), { version: 5 })).statusCode).toBe(400);
    r.advance(MATCH_TICKET_TTL_MS + 1);
    const late = await r.post(b, joinUrl(t.id), joinBody());
    expect(late.statusCode).toBe(410);
    expect(late.json()).toEqual({ error: 'ticket-expired' });
  });

  it('answers 409 ticket-unjoined to a submit before seat 1 is taken', async () => {
    const r = await setup();
    const a = await r.account('host3');
    const t = await issue(r, a, fx());
    const res = await r.post(a, resultUrl(t.id), submissionOf(fx()));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'ticket-unjoined' });
    expect(r.resimCalls()).toBe(0);
  });

  it('keeps seat 0 pending, then settles when seat 1 submits the same log with one re-simulation', async () => {
    const r = await setup();
    const a = await r.account('host4'), b = await r.account('guest4');
    const t = await issue(r, a, fx());
    expect((await r.post(b, joinUrl(t.id), joinBody())).statusCode).toBe(200);
    r.advance(300_000); // the match is played: a finished log is no longer than the time since the join allows
    const first = await r.post(a, resultUrl(t.id), submissionOf(fx()));
    expect(first.statusCode).toBe(202);
    expect(first.json()).toEqual({ status: 'pending' });
    const replay = await r.post(a, resultUrl(t.id), submissionOf(fx()));
    expect(replay.statusCode).toBe(202);
    expect(r.resimCalls()).toBe(1);
    const second = await r.post(b, resultUrl(t.id), submissionOf(fx()));
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({ status: 'accepted', result: { ticketId: t.id, mode: 'online', winner: fx().expected.winner, ticks: fx().expected.ticks, checksum: checksumOf(fx()) } });
    // The achievements read these facts of the replay's end state (#2937), never of the request.
    const { state } = startResimulation(fx(), decodeFrames(fx().frames)[Symbol.iterator]()).advance(Infinity)!;
    expect(second.json().result).toMatchObject({ longest: state.stats.longest, deficits: state.maxDeficit, faults: state.stats.faults });
    expect(state.stats.longest).toBeGreaterThan(0);
    expect(r.resimCalls()).toBe(1);
    const final = await r.post(a, resultUrl(t.id), submissionOf(fx()));
    expect(final.statusCode).toBe(200);
    expect(final.json()).toEqual(second.json());
  });

  it('logs each refused submit of an open online ticket with ticket id, seat and reason only (#1469)', async () => {
    const rejected = rejectedLines();
    const r = await setup();
    const a = await r.account('host-refused'), b = await r.account('guest-refused');
    const t = await issue(r, a, fx());
    await r.post(b, joinUrl(t.id), joinBody());
    r.advance(300_000);
    const wrong = { ...submissionOf(fx()), checksum: (checksumOf(fx()) ^ 1) >>> 0 };
    for (const who of [a, b]) {
      const res = await r.post(who, resultUrl(t.id), wrong);
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ status: 'rejected', reason: 'checksum' });
    }
    expect((await r.app.inject({ method: 'GET', url: `/account/matches/tickets/${t.id}`, headers: a.headers })).json()).toMatchObject({ status: 'open' });
    expect(rejected()).toEqual([
      { event: 'result-rejected', ticket: t.id, seat: 0, reason: 'checksum' },
      { event: 'result-rejected', ticket: t.id, seat: 1, reason: 'checksum' },
    ]);
  });

  it('writes no result-rejected line for an accepted or pending submit (#1469)', async () => {
    const rejected = rejectedLines();
    const r = await setup();
    const a = await r.account('host-ok'), b = await r.account('guest-ok');
    const t = await issue(r, a, fx());
    await r.post(b, joinUrl(t.id), joinBody());
    r.advance(300_000);
    expect((await r.post(a, resultUrl(t.id), submissionOf(fx()))).statusCode).toBe(202);
    expect((await r.post(b, resultUrl(t.id), submissionOf(fx()))).statusCode).toBe(200);
    expect((await r.post(a, resultUrl(t.id), submissionOf(fx()))).statusCode).toBe(200);
    expect(rejected()).toEqual([]);
  });

  it('stores a different finished log of the other seat as a divergence: no penalty now, void after one objection time', async () => {
    const r = await setup();
    const a = await r.account('host5'), b = await r.account('guest5');
    const t = await issue(r, a, fx());
    await r.post(b, joinUrl(t.id), joinBody());
    r.advance(300_000);
    expect((await r.post(a, resultUrl(t.id), submissionOf(fx()))).statusCode).toBe(202);
    const frames = decodeFrames(fx().frames).map((p, i) => (i === 500 ? ([{ ...p[0], jump: !p[0].jump }, p[1]] as const) : p));
    const res = await r.post(b, resultUrl(t.id), { ...logOf(frames), checksum: checksumOf(fx()) });
    expect(res.statusCode).toBe(202);
    expect(r.resimCalls()).toBe(2);
    expect((await r.post(a, resultUrl(t.id), submissionOf(fx()))).json()).toEqual({ status: 'pending' });
    r.advance(91_000);
    const mine = await r.post(a, resultUrl(t.id), submissionOf(fx()));
    expect(mine.statusCode).toBe(409);
    expect(mine.json()).toEqual({ error: 'ticket-void', reason: 'diverged' });
  });
});

describe('match results: bounded verifier', () => {
  it('answers 503 verifier-busy when the queue is full and keeps the ticket open', async () => {
    const r = await setup({ limits: { maxVerifying: 1, maxQueued: 0 } });
    const a = await r.account('busy-a'), b = await r.account('busy-b');
    const fx = fixtureOf('bot-hard-win');
    const ta = await issue(r, a, fx), tb = await issue(r, b, fx);
    r.stall(true);
    const running = r.post(a, resultUrl(ta.id), submissionOf(fx));
    await vi.waitFor(() => expect(r.resimCalls()).toBe(1));
    const busy = await r.post(b, resultUrl(tb.id), submissionOf(fx));
    expect(busy.statusCode).toBe(503);
    expect(busy.body).toBe('{"error":"verifier-busy"}');
    expect(busy.headers['retry-after']).toBe('5');
    // the stalled run now finishes on the real simulation, and the busy ticket is still open
    r.stall(false);
    expect([200, 503]).toContain((await running).statusCode);
    const retry = await r.post(b, resultUrl(tb.id), submissionOf(fx));
    expect(retry.statusCode).toBe(200);
  });

  it.each(['digest lookup', 'final commit'])('releases the verifier slot before a blocked %s', async phase => {
    const r = await setup({ limits: { maxVerifying: 1, maxQueued: 0 } });
    const a = await r.account('commit-a'), b = await r.account('commit-b');
    const fx = fixtureOf('bot-hard-win');
    const ta = await issue(r, a, fx), tb = await issue(r, b, fx);
    const commit = r.store.matches.commit.bind(r.store.matches);
    let entered = false;
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(r.store.matches, 'commit').mockImplementation(async (...args) => {
      if (args[2] === ta.id && args[3].digest && (phase === 'final commit' ? !!args[3].outcome : !args[3].outcome)) { entered = true; await blocked; }
      return commit(...args);
    });
    const first = r.post(a, resultUrl(ta.id), submissionOf(fx));
    await vi.waitFor(() => expect(entered).toBe(true));
    const second = await r.post(b, resultUrl(tb.id), submissionOf(fx));
    r.advance(5000); // Time waiting for the database must not consume the compute budget.
    release();
    expect((await first).statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(r.resimCalls()).toBe(2);
  });

  it.each(['digest lookup', 'final commit'])('retries an online submission whose receipt was evicted during the %s', async phase => {
    const r = await setup();
    const a = await r.account('evicted-a'), b = await r.account('evicted-b');
    const fx = fixtureOf('online-turbo-bo3');
    const t = await issue(r, a, fx);
    await r.post(b, joinUrl(t.id), joinBody());
    r.advance(matchMs(fx));
    const commit = r.store.matches.commit.bind(r.store.matches);
    let evict = true;
    vi.spyOn(r.store.matches, 'commit').mockImplementation(async (...args) => {
      if (evict && args[3].digest && (phase === 'final commit' ? !!args[3].outcome : !args[3].outcome)) {
        evict = false;
        // Nine concurrent receipts displace this request's marker in the capped seat list.
        for (let i = 0; i < 9; i++) await commit(args[0], args[1], args[2], { ...args[3], digest: null, outcome: null, receipt: `other-${i}` });
        r.advance(1000);
      }
      return commit(...args);
    });
    const first = await r.post(a, resultUrl(t.id), submissionOf(fx));
    expect(first.statusCode).toBe(503);
    expect(first.body).toBe('{"error":"verifier-timeout"}');
    expect(first.headers['retry-after']).toBe('30');
    const status = await r.app.inject({ method: 'GET', url: ROUTES.matchStatus.path.replace(':id', t.id), headers: a.headers });
    expect(status.json()).toMatchObject({ status: 'open' });
    expect((await r.post(a, resultUrl(t.id), submissionOf(fx))).statusCode).toBe(202);
  });

  it('charges digest and re-simulation to one compute budget across separate slots', async () => {
    const r = await setup({
      limits: { deadlineMs: 2000, chunkTicks: MATCH_LOG_TICKS },
      digest: async (...args) => { r.advance(1500); return matchDigest(...args); },
      resimulate: (...args) => {
        const real = startResimulation(...args);
        return { advance: ticks => { r.advance(600); return real.advance(ticks); } };
      },
    });
    const a = await r.account('shared-budget'), fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const res = await r.post(a, resultUrl(t.id), submissionOf(fx));
    expect(res.statusCode).toBe(503);
    expect(res.body).toBe('{"error":"verifier-timeout"}');
  });

  it('answers 503 verifier-timeout past the deadline, keeps the ticket open and accepts a later submit', async () => {
    const r = await setup({ limits: { deadlineMs: 2000 } });
    const a = await r.account('timeout');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    r.stall(true);
    const slow = r.post(a, resultUrl(t.id), submissionOf(fx));
    await vi.waitFor(() => expect(r.resimCalls()).toBe(1));
    r.advance(5000);
    const res = await slow;
    expect(res.statusCode).toBe(503);
    expect(res.body).toBe('{"error":"verifier-timeout"}');
    expect(res.headers['retry-after']).toBe('30');
    r.stall(false);
    const later = await r.post(a, resultUrl(t.id), submissionOf(fx));
    expect(later.statusCode).toBe(200);
    expect(later.json().status).toBe('accepted');
  });
});

describe('match verifier: deadline on the real simulation', () => {
  const fx = fixtureOf('bot-hard-win');
  const head = { seed: fx.seed, initialFrame: fx.initialFrame ?? 0, rules: fx.rules };
  const { body, length } = submissionOf(fx);

  it('times out a run whose final chunk completes after the deadline', async () => {
    // One chunk covers the whole match, and each clock read is 1 s later: the run finishes in its first
    // chunk, but past the 500 ms budget, so the deadline must win over the finished outcome.
    let t = 0;
    const verifier = createVerifier({ ...DEFAULT_MATCH_LIMITS, deadlineMs: 500, chunkTicks: MATCH_LOG_TICKS }, () => (t += 1000));
    await expect(verifier.run(slot => slot.resimulate(head, body, length))).rejects.toBeInstanceOf(VerifierTimeoutError);
  });

  it('finishes the same run inside the budget on the real stepping, in several chunks', async () => {
    let t = 0;
    const verifier = createVerifier({ ...DEFAULT_MATCH_LIMITS, deadlineMs: 500, chunkTicks: 1024 }, () => t++);
    const outcome = await verifier.run(slot => slot.resimulate(head, body, length));
    expect(outcome.finish).not.toBeNull();
    expect(outcome.checksum >>> 0).toBe(checksumOf(fx));
    expect(t).toBeGreaterThan(2); // several chunks, one clock read each
  });

  it('times out a digest whose last batch ends past the deadline (real walk, shorter than one yield interval)', async () => {
    // The fixture log is far below the 16,384 frames between digest pauses: only the check at completion can see the budget.
    let t = 0;
    const verifier = createVerifier({ ...DEFAULT_MATCH_LIMITS, deadlineMs: 500 }, () => (t += 1000));
    const frames = decodeFrames(fx.frames).slice(0, 10_000);
    await expect(verifier.run(slot => matchDigest('x', frames.length, frames, slot.check))).rejects.toBeInstanceOf(VerifierTimeoutError);
  });

  it('spends one budget per request: the digest walk counts against the same deadline', async () => {
    let t = 0;
    const verifier = createVerifier({ ...DEFAULT_MATCH_LIMITS, deadlineMs: 500 }, () => (t += 1000));
    const walk = verifier.run(async slot => { await matchDigest('x', MATCH_LOG_TICKS, (function* () { for (let i = 0; i < MATCH_LOG_TICKS; i++) yield [IDLE, IDLE] as const; })(), slot.check); });
    await expect(walk).rejects.toBeInstanceOf(VerifierTimeoutError);
  });
});

describe('match routes: no secret in a response or a log line', () => {
  it('never echoes the cookie, the bearer secret or the submitted body', async () => {
    const lines: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(' ')); });
    const r = await setup();
    const a = await r.account('secrets');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const sub = submissionOf(fx);
    const responses = [
      await r.post(a, resultUrl(t.id), { ...sub, checksum: 1 }),
      await r.post(a, resultUrl(t.id), sub),
      await r.post(a, resultUrl(t.id), { ...sub, body: '%%%' }),
      await r.post(a, joinUrl(t.id), joinBody()),
      await r.post(a, TICKETS, { nonsense: true }),
    ];
    const secrets = [a.cookie.split('=')[1]!, a.bearer, a.headers['x-csrf-token']!, sub.body.slice(0, 40)];
    const seen = [...responses.map(res => `${JSON.stringify(res.headers)} ${res.body}`), ...lines].join('\n');
    for (const s of secrets) expect(seen.includes(s)).toBe(false);
  });

  it('logs an unexpected exception of a match route without its message, stack or any client data', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(' ')); });
    const r = await setup();
    const a = await r.account('crash');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const sub = submissionOf(fx);
    // an internal failure whose text carries what a careless store might put there: the ticket id and log text
    vi.spyOn(r.store.matches, 'commit').mockRejectedValue(Object.assign(new Error(`boom ${t.id} ${sub.body.slice(0, 40)}`), { code: 'XX000' }));
    const res = await r.post(a, resultUrl(t.id), sub);
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'internal' });
    expect(lines).toHaveLength(1);
    const logged = JSON.parse(lines[0]!) as { event: string; route: string; error: Record<string, unknown> };
    expect(logged).toMatchObject({ event: 'internal-error', route: ROUTES.matchResult.path, error: { name: 'Error', code: 'XX000' } });
    for (const s of ['boom', t.id, sub.body.slice(0, 40), 'at ']) expect(lines[0]!.includes(s), s).toBe(false);
  });
});

describe('match results: the offline time budget of a profile (#3168)', () => {
  it('answers 503 verifier-busy over the budget, then books the same log sent again', async () => {
    const r = await setup(), a = await r.account('budget'), fx = fixtureOf('bot-hard-win');
    await r.addProfile(a, 'p1');
    r.setSeed(fx.seed);
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const id = ((await r.post(a, TICKETS, { ...request(fx), profileId: 'p1' })).json() as { id: string }).id;
      expect((await r.post(a, startUrl(id), {})).statusCode).toBe(200);
      ids.push(id);
    }
    r.advance(matchMs(fx));
    const send = (id: string) => r.post(a, resultUrl(id), submissionOf(fx));
    for (const id of ids.slice(0, 2)) expect((await send(id)).json()).toMatchObject({ status: 'accepted' });
    const held = await send(ids[2]!);
    expect([held.statusCode, held.json()]).toEqual([503, { error: 'verifier-busy' }]);
    r.advance(matchMs(fx));
    expect((await send(ids[2]!)).json()).toMatchObject({ status: 'accepted' });
  });
});

it('3155 a failed match sweep reaches the log', async () => {
  const { store } = memoryWorld();
  store.matches.settleDue = async () => { throw Object.assign(new Error('secret detail'), { code: '53100' }); };
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const app = await testApp({ store, hashSecret: s => s, newSecret: () => 'x', matches: { enabled: true, sweepMs: 5 } });
  closers.push(() => app.close());
  await vi.waitFor(() => expect(log).toHaveBeenCalledWith('match sweep failed: Error [53100]'));
  log.mockRestore();
});
