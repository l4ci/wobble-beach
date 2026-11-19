import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CANONICAL_VERSION, ONLINE_LEVEL, encodeInputBody, startResimulation, MAX_TICKS } from '@wobble/shared/match';
import { MATCH_LOG_BYTES, MATCH_LOG_TICKS, MATCH_TICKET_TTL_MS, ROUTES, routePath, type MatchVerdict } from '@wobble/shared/protocol';
import { decodeFrames, IDLE, type ConformanceFixture } from '../../../tests/fixtures/conformance/conformance';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import { DEFAULT_LIMITS } from '../src/config';

// Match tickets and the bounded verifier (#1078, slice 2). Dark: the routes exist only with `matches.enabled`.
const origin = 'https://wobble-beach.gg';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const fixtures = (JSON.parse(readFileSync(new URL('../../../tests/fixtures/conformance/matches.json', import.meta.url), 'utf8')) as { fixtures: ConformanceFixture[] }).fixtures;
const fixtureOf = (name: string) => fixtures.find(f => f.name === name)!;
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of closers.splice(0)) await close(); });

const TICKETS = ROUTES.matchTicket.path;
const joinUrl = (id: string) => routePath(ROUTES.matchJoin.path, { id });
const resultUrl = (id: string) => routePath(ROUTES.matchResult.path, { id });

type Matches = NonNullable<AppDeps['matches']>;
interface Account { headers: Record<string, string>; cookie: string; bearer: string }

async function setup(matches: Partial<Matches> | null = {}) {
  let now = 10_000_000, token = '', seed = 1, resimCalls = 0, stall = false;
  const store = memoryStore(() => now), auth = memoryAuthStore();
  const resimulate: NonNullable<Matches['resimulate']> = (head, frames) => {
    resimCalls++;
    const real = startResimulation(head, frames);
    return { advance: budget => (stall ? null : real.advance(budget)) };
  };
  const common = {
    store, hashSecret: hash, newSecret: () => randomBytes(32).toString('hex'),
    limits: { ...DEFAULT_LIMITS, requestsPerMinute: 1_000_000 },
    auth: {
      store: auth, now: () => now,
      policy: loadAuthPolicy({ AUTH_SESSION_PER_SESSION: '10000', AUTH_SESSION_PER_IP: '10000', AUTH_REQUESTS_PER_IP: '1000', AUTH_REQUESTS_PER_ADDRESS: '100', AUTH_CONFIRM_PER_IP: '1000' }),
      mailer: { async sendLogin(_email: string, link: string) { token = link.split('=')[1]!.split('&')[0]!; } },
    },
  };
  const build = async (m: Partial<Matches> | null) => {
    const app = await buildApp({ ...common, ...(m === null ? {} : { matches: { enabled: true, now: () => now, newSeed: () => seed, resimulate, ...m } }) } as AppDeps);
    closers.push(() => app.close());
    return app;
  };
  const app = await build(matches);
  const account = async (name: string): Promise<Account> => {
    const requested = await app.inject({ method: 'POST', url: '/account/login', headers: { origin }, payload: { email: `${name}@example.com` } });
    const login = await app.inject({ method: 'POST', url: '/account/confirm', headers: { origin, 'x-wobble-confirm': '1', cookie: String(requested.headers['set-cookie']).split(';')[0] }, payload: { token } });
    const bearer = randomBytes(24).toString('hex');
    await store.createDevice(hash(bearer));
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    return { cookie, bearer, headers: { origin, cookie, 'x-csrf-token': login.json().csrfToken, authorization: `Bearer ${bearer}` } };
  };
  return {
    app, build, account, store,
    advance: (ms: number) => { now += ms; },
    setSeed: (s: number) => { seed = s; },
    resimCalls: () => resimCalls,
    stall: (v: boolean) => { stall = v; },
    post: (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) }),
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;

const request = (fx: ConformanceFixture) => ({
  version: CANONICAL_VERSION, mode: fx.rules.mode, rules: { mode: fx.rules.mode, custom: fx.rules.custom, turbo: fx.rules.turbo, setsMode: fx.rules.setsMode },
  ...(fx.rules.level === undefined ? {} : { level: fx.rules.level }), ...(fx.initialFrame === undefined ? {} : { initialFrame: fx.initialFrame }),
});
const checksumOf = (fx: ConformanceFixture) => parseInt(fx.expected.checksum, 16) >>> 0;
const logOf = (frames: ReturnType<typeof decodeFrames>) => ({ body: encodeInputBody(frames), length: frames.length });
const submissionOf = (fx: ConformanceFixture) => ({ ...logOf(decodeFrames(fx.frames)), checksum: checksumOf(fx) });

async function issue(r: Rig, a: Account, fx: ConformanceFixture) {
  r.setSeed(fx.seed);
  const res = await r.post(a, TICKETS, request(fx));
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; side: 0 | 1; seed: number; rules: Record<string, unknown>; initialFrame: number; version: string; expiresAt: number };
}

describe('match tickets: switch', () => {
  it('answers 404 on all three routes while MATCH_VERIFY is off', async () => {
    for (const matches of [null, { enabled: false }] as const) {
      const r = await setup(matches);
      const a = await r.account('off');
      for (const url of [TICKETS, joinUrl('x'.repeat(22)), resultUrl('x'.repeat(22))]) {
        expect((await r.post(a, url, {})).statusCode, url).toBe(404);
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
  it('issues a ticket with a server seed and the stored rules', async () => {
    const r = await setup();
    const a = await r.account('issue');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    expect(t.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(t).toMatchObject({ side: 0, mode: 'bot', seed: fx.seed, initialFrame: 0, version: CANONICAL_VERSION, rules: { mode: 'bot', turbo: false, setsMode: 1, level: 2, custom: fx.rules.custom } });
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

  it('answers 400 invalid-ticket for bots mode, a bad custom value, mode mismatch, a bad level or frame', async () => {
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
      { ...base, initialFrame: -1 },
      { ...base, initialFrame: 2 ** 31 },
      { ...base, profileId: 'bad id!' },
      { ...base, rules: { ...base.rules, setsMode: 2 } },
      'text', null, [],
    ];
    for (const payload of bad) {
      const res = await r.post(a, TICKETS, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid-ticket' });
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

  it('budgets issue and join per account: 429 rate-limit with Retry-After', async () => {
    const r = await setup({ limits: { maxOpenTickets: 1000 } });
    const a = await r.account('budget'), b = await r.account('budget-b');
    const body = request(fixtureOf('bot-hard-win'));
    for (let i = 0; i < 10; i++) expect((await r.post(a, TICKETS, body)).statusCode, String(i)).toBe(201);
    const refused = await r.post(a, TICKETS, body);
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toEqual({ error: 'rate-limit' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect((await r.post(b, TICKETS, body)).statusCode).toBe(201);
    r.advance(61_000);
    expect((await r.post(a, TICKETS, body)).statusCode).toBe(201);
  });

  it('budgets submits per account: 429 rate-limit with Retry-After', async () => {
    const r = await setup({ limits: { submitPerMinute: 2 } });
    const a = await r.account('submit-budget');
    for (let i = 0; i < 2; i++) expect((await r.post(a, resultUrl('a'.repeat(22)), { length: 1, body: '', checksum: 0 })).statusCode).not.toBe(429);
    const refused = await r.post(a, resultUrl('a'.repeat(22)), { length: 1, body: '', checksum: 0 });
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toEqual({ error: 'rate-limit' });
    expect(refused.headers['retry-after']).toBeDefined();
  });
});

describe('match results: verification of recorded matches', () => {
  const cases = ['bot-hard-win', 'bot-easy-loss', 'tournament-match', 'bot-best-of-five', 'bot-touch-limit-one', 'bot-initial-frame'];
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
    const r = await setup();
    const a = await r.account('truncated');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const res = await r.post(a, resultUrl(t.id), { ...logOf(decodeFrames(fx.frames).slice(0, 5000)), checksum: checksumOf(fx) });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'no-finish' });
  });

  it('rejects frames after the game over with reason trailing-frames', async () => {
    const r = await setup();
    const a = await r.account('trailing');
    const fx = fixtureOf('bot-hard-win');
    const t = await issue(r, a, fx);
    const frames = [...decodeFrames(fx.frames), ...Array.from({ length: 30 }, () => [IDLE, IDLE] as const)];
    const res = await r.post(a, resultUrl(t.id), { ...logOf(frames), checksum: checksumOf(fx) });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'trailing-frames' });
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
    await expectStillOpen(r, a, t.id);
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

  it('closes a ticket of another version as rejected/version and answers 409 version-mismatch', async () => {
    const r = await setup({ version: 'sim-0.economy-0' });
    const a = await r.account('old-version');
    const fx = fixtureOf('bot-hard-win');
    r.setSeed(fx.seed);
    const issued = await r.post(a, TICKETS, { ...request(fx), version: 'sim-0.economy-0' });
    expect(issued.statusCode).toBe(201);
    const current = await r.build({});
    const res = await current.inject({ method: 'POST', url: resultUrl(issued.json().id), headers: a.headers, payload: submissionOf(fx) });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'version-mismatch', expected: CANONICAL_VERSION });
    expect(r.resimCalls()).toBe(0);
    const again = await current.inject({ method: 'POST', url: resultUrl(issued.json().id), headers: a.headers, payload: submissionOf(fx) });
    expect(again.statusCode).toBe(422);
    expect(again.json()).toEqual({ status: 'rejected', reason: 'version' });
  });
});

describe('match tickets: online seats', () => {
  const fx = () => fixtureOf('online-turbo-bo3');

  it('lets a second account join seat 1, idempotently, and refuses the issuer and a third account', async () => {
    const r = await setup();
    const a = await r.account('host'), b = await r.account('guest'), c = await r.account('third');
    const t = await issue(r, a, fx());
    const join = await r.post(b, joinUrl(t.id), { version: CANONICAL_VERSION });
    expect(join.statusCode).toBe(200);
    expect(join.json()).toMatchObject({ id: t.id, side: 1, mode: 'online', seed: fx().seed, version: CANONICAL_VERSION });
    const again = await r.post(b, joinUrl(t.id), { version: CANONICAL_VERSION });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(join.json());
    const own = await r.post(a, joinUrl(t.id), { version: CANONICAL_VERSION });
    expect(own.statusCode).toBe(409);
    expect(own.json()).toEqual({ error: 'same-account' });
    const late = await r.post(c, joinUrl(t.id), { version: CANONICAL_VERSION });
    expect(late.statusCode).toBe(409);
    expect(late.json()).toEqual({ error: 'ticket-taken' });
  });

  it('refuses joins of unknown, non-online, expired or version-mismatched tickets', async () => {
    const r = await setup();
    const a = await r.account('host2'), b = await r.account('guest2');
    const bot = await issue(r, a, fixtureOf('bot-hard-win'));
    for (const id of [bot.id, 'z'.repeat(22)]) {
      const res = await r.post(b, joinUrl(id), { version: CANONICAL_VERSION });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'not-found' });
    }
    const t = await issue(r, a, fx());
    const wrong = await r.post(b, joinUrl(t.id), { version: 'sim-0.economy-0' });
    expect(wrong.statusCode).toBe(409);
    expect(wrong.json()).toEqual({ error: 'version-mismatch', expected: CANONICAL_VERSION });
    expect((await r.post(b, joinUrl(t.id), { version: 5 })).statusCode).toBe(400);
    r.advance(MATCH_TICKET_TTL_MS + 1);
    const late = await r.post(b, joinUrl(t.id), { version: CANONICAL_VERSION });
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
    expect((await r.post(b, joinUrl(t.id), { version: CANONICAL_VERSION })).statusCode).toBe(200);
    const first = await r.post(a, resultUrl(t.id), submissionOf(fx()));
    expect(first.statusCode).toBe(202);
    expect(first.json()).toEqual({ status: 'pending' });
    const replay = await r.post(a, resultUrl(t.id), submissionOf(fx()));
    expect(replay.statusCode).toBe(202);
    expect(r.resimCalls()).toBe(1);
    const second = await r.post(b, resultUrl(t.id), submissionOf(fx()));
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({ status: 'accepted', result: { ticketId: t.id, mode: 'online', winner: fx().expected.winner, ticks: fx().expected.ticks, checksum: checksumOf(fx()) } });
    expect(r.resimCalls()).toBe(1);
    const final = await r.post(a, resultUrl(t.id), submissionOf(fx()));
    expect(final.statusCode).toBe(200);
    expect(final.json()).toEqual(second.json());
  });

  it('closes the ticket as rejected/disagree when the seats submit different logs', async () => {
    const r = await setup();
    const a = await r.account('host5'), b = await r.account('guest5');
    const t = await issue(r, a, fx());
    await r.post(b, joinUrl(t.id), { version: CANONICAL_VERSION });
    expect((await r.post(a, resultUrl(t.id), submissionOf(fx()))).statusCode).toBe(202);
    const frames = decodeFrames(fx().frames).map((p, i) => (i === 500 ? ([{ ...p[0], jump: !p[0].jump }, p[1]] as const) : p));
    const res = await r.post(b, resultUrl(t.id), { ...logOf(frames), checksum: checksumOf(fx()) });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'disagree' });
    expect(r.resimCalls()).toBe(1);
    const mine = await r.post(a, resultUrl(t.id), submissionOf(fx()));
    expect(mine.statusCode).toBe(422);
    expect(mine.json()).toEqual({ status: 'rejected', reason: 'disagree' });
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
    expect(busy.json()).toEqual({ error: 'verifier-busy' });
    expect(busy.headers['retry-after']).toBe('5');
    // the stalled run now finishes on the real simulation, and the busy ticket is still open
    r.stall(false);
    expect([200, 503]).toContain((await running).statusCode);
    const retry = await r.post(b, resultUrl(tb.id), submissionOf(fx));
    expect(retry.statusCode).toBe(200);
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
    expect(res.json()).toEqual({ error: 'verifier-timeout' });
    expect(res.headers['retry-after']).toBe('30');
    r.stall(false);
    const later = await r.post(a, resultUrl(t.id), submissionOf(fx));
    expect(later.statusCode).toBe(200);
    expect(later.json().status).toBe('accepted');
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
      await r.post(a, joinUrl(t.id), { version: CANONICAL_VERSION }),
      await r.post(a, TICKETS, { nonsense: true }),
    ];
    const secrets = [a.cookie.split('=')[1]!, a.bearer, a.headers['x-csrf-token']!, sub.body.slice(0, 40)];
    const seen = [...responses.map(res => `${JSON.stringify(res.headers)} ${res.body}`), ...lines].join('\n');
    for (const s of secrets) expect(seen.includes(s)).toBe(false);
  });
});
