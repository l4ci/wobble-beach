import { describe, expect, it, vi } from 'vitest';
import type { MatchTicket } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT, samePlayRules, type CustomRules, type RuleInputs } from '../../../src/config/rules';
import { TICKETS_OFF_MS, type Reply, type SeatTimers, type TicketClient } from '../../../src/app/online/match-ticket';
import { failure, marks } from './ticket-reply';
import { createTicketIssuer, joinFits, LOCAL_BACKOFF, ONLINE_BACKOFF, ticketFits, ticketRequest, type BackoffRule, type TicketAsk } from '../../../src/app/ticket-issuer';
import { MATCH_ERROR_CODES, isMatchTicketRequest, weeklyEventAt } from '@wobble/shared/protocol';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';

// #1599: the one issuer of online and local tickets. Deadline, backoff, request body and reply check are tested here, with a
// fake clock and the in-memory `TicketClient`; the services keep only their wiring tests.

const DECLARED = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-27', weekly: '2026-11-23' } };
const DECLARED_1 = { ...DECLARED, loadout: { ...DECLARED.loadout, color: 'Blau' } };
const RULES: RuleInputs = { mode: 'bot', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const ONLINE: TicketAsk = { mode: 'online', rules: { ...RULES, mode: 'online', setsMode: 1 }, profileId: 'p0', declared: DECLARED };
const BOT: TicketAsk = { mode: 'bot', rules: RULES, level: 2, initialFrame: 77, declared: DECLARED, profiles: ['p0', null], declared1: null };

const ticketOf = (ask: TicketAsk, over: Partial<MatchTicket> = {}): MatchTicket => ({
  id: 't1', side: 0, mode: ask.mode, seed: 42, initialFrame: ask.mode === 'online' ? 0 : ask.initialFrame, version: CANONICAL_VERSION, expiresAt: 1, declared: DECLARED,
  rules: { mode: ask.mode, turbo: ask.rules.turbo, setsMode: ask.rules.setsMode, level: ask.mode === 'online' ? 1 : ask.level, custom: { ...ask.rules.custom } }, ...over,
});

/** Timers the test runs by hand, with the clock they advance. */
function fakeClock(): SeatTimers & { now(): number; advance(ms: number): void } {
  let now = 1000, next = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    set(fn, ms) { due.set(++next, { at: now + ms, fn }); return next; },
    clear(h) { due.delete(h as number); },
    advance(ms) { now += ms; for (const [h, t] of [...due]) if (t.at <= now) { due.delete(h); t.fn(); } },
  };
}

function rig(opts: { backsOff?: BackoffRule; reply?: () => Promise<Reply<MatchTicket>>; usable?: boolean } = {}) {
  const clock = fakeClock(), signals: AbortSignal[] = [];
  const answer = (signal?: AbortSignal) => { if (signal) signals.push(signal); return opts.reply?.() ?? Promise.resolve<Reply<MatchTicket>>({ ok: true, status: 201, body: ticketOf(BOT) }); };
  const client: TicketClient = {
    usable: () => opts.usable ?? true,
    issue: vi.fn((_req, o) => answer(o?.signal)),
    join: vi.fn((_id, _req, o) => answer(o?.signal)),
    bracket: vi.fn((req, o) => { if (o?.signal) signals.push(o.signal); return opts.reply ? opts.reply() as never : Promise.resolve({ ok: true as const, status: 201, body: { bracketId: 'br-1', ...req } }); }),
    rankedPass: vi.fn(), checkpoint: vi.fn(), submit: vi.fn(), status: vi.fn(), publicId: vi.fn(), ...marks(), register: vi.fn(),
  };
  const issuer = createTicketIssuer({ client, now: clock.now, timers: clock, deadlineMs: 1500, backsOff: opts.backsOff ?? LOCAL_BACKOFF });
  return { clock, client, issuer, signals };
}
const never = () => new Promise<Reply<MatchTicket>>(() => {});

describe('#3099: a server from before the arena of a run match', () => {
  const RUN: TicketAsk = { ...BOT, level: 0, rules: { ...RULES, setsMode: 1, run: { v: 1, step: 2, picks: ['feet'], arena: 'moon' } } } as TicketAsk;
  /** Such a server knows only the three older fields and refuses any other as an invalid request. */
  const older = (body: MatchTicket) => async (req: { rules: { run?: object } }): Promise<Reply<MatchTicket>> =>
    Object.keys(req.rules.run ?? {}).length > 3 ? { ok: false, status: 400, error: MATCH_ERROR_CODES.invalidTicket.error, reason: null, retryAfterMs: null } : { ok: true, status: 201, body };
  const asked = (client: TicketClient) => vi.mocked(client.issue).mock.calls.map(([req]) => req.rules.run);

  it('is asked once more without the arena, and the run match gets its ticket', async () => {
    const { client, issuer } = rig(), ticket = ticketOf(RUN);
    ticket.rules.run = { v: 1, step: 2, picks: ['feet'] };
    vi.mocked(client.issue).mockImplementation(older(ticket) as TicketClient['issue']);
    expect(await issuer.issue(RUN)).toEqual({ kind: 'issued', ticket });
    expect(asked(client)).toEqual([{ v: 1, step: 2, picks: ['feet'], arena: 'moon' }, { v: 1, step: 2, picks: ['feet'] }]);
  });
  it('is not asked again after any other refusal, for a match without a run, nor for one that pays a card (#3093)', async () => {
    const CARD = { ...RUN, rules: { ...RUN.rules, run: { v: 2, step: 40, picks: ['feet'], arena: 'moon', card: 'gold' } } } as TicketAsk;
    const refused = (error: string, status: number) => ({ reply: () => Promise.resolve<Reply<MatchTicket>>({ ok: false, status, error, reason: null, retryAfterMs: null }) });
    for (const [ask, error, status] of [[RUN, 'too-many-tickets', 429], [BOT, 'invalid-ticket', 400], [CARD, 'invalid-ticket', 400]] as const) {
      const { client, issuer } = rig(refused(error, status));
      expect(await issuer.issue(ask)).toMatchObject({ kind: 'failed' });
      expect(client.issue).toHaveBeenCalledTimes(1);
    }
  });
});

describe('#2886: an online request names the profile that plays', () => {
  const online = ticketOf(ONLINE), expectJoin = { id: 't1', seed: 42, rules: ONLINE.rules };
  const joinReq = { version: CANONICAL_VERSION, profileId: 'p1', declared: DECLARED };
  /** A server that does not hold the profile: refuses every request that names one, answers the rest with `body`. */
  function without<T>(body: T) {
    const asked: (string | undefined | null)[] = [];
    return { asked, reply: async (req: { profileId?: string | null }): Promise<Reply<T>> => {
      asked.push(req.profileId);
      return req.profileId ? { ok: false, status: 400, error: 'unknown-profile', reason: null, retryAfterMs: null } : { ok: true, status: 201, body };
    } };
  }

  it('the ticket request carries it, and leaves the field out only for null', () => {
    expect(ticketRequest(ONLINE)).toMatchObject({ mode: 'online', profileId: 'p0' });
    expect(ticketRequest({ ...ONLINE, profileId: null } as TicketAsk)).not.toHaveProperty('profileId');
  });

  it('a profile the server does not hold yet: asked again without it, so the match keeps its ticket (AC-5)', async () => {
    const r = rig({ backsOff: ONLINE_BACKOFF }), host = without(online), guest = without({ ...online, side: 1 as const }), pass = without({ pass: 'PASS1', expiresAt: 0 });
    vi.mocked(r.client.issue).mockImplementation(req => host.reply(req));
    vi.mocked(r.client.join).mockImplementation((_id, req) => guest.reply(req));
    vi.mocked(r.client.rankedPass).mockImplementation(req => pass.reply(req));
    expect(await r.issuer.issue(ONLINE)).toMatchObject({ kind: 'issued', ticket: { id: 't1' } });
    expect(await r.issuer.join(joinReq, expectJoin)).toMatchObject({ kind: 'issued', ticket: { side: 1 } });
    expect(await r.issuer.pass(joinReq)).toMatchObject({ ok: true, body: { pass: 'PASS1' } });
    expect(host.asked).toEqual(['p0', undefined]);
    expect(guest.asked).toEqual(['p1', null]);
    expect(pass.asked).toEqual(['p1', null]);
  });

  it('any other refusal is not asked again, and both tries share one deadline', async () => {
    const refused = rig({ reply: async () => failure(400, 'too-many') });
    expect((await refused.issuer.join(joinReq, expectJoin)).kind).toBe('failed');
    expect(refused.client.join).toHaveBeenCalledTimes(1);
    const r = rig(), signals: (AbortSignal | undefined)[] = [];
    vi.mocked(r.client.join).mockImplementation((_id, req, o) => { signals.push(o?.signal); return req.profileId ? Promise.resolve(failure(400, 'unknown-profile')) : never(); });
    const joined = r.issuer.join(joinReq, expectJoin);
    await vi.waitFor(() => { expect(signals).toHaveLength(2); });
    r.clock.advance(1500);
    expect(signals[1]).toBe(signals[0]);
    expect(await joined).toMatchObject({ kind: 'failed', failure: { why: 'no answer in time' } });
  });
});

describe('one deadline that aborts the request (AC-1)', () => {
  it('a ticket request past its deadline is aborted and counts as no answer, offline, in online and local mode', async () => {
    for (const ask of [ONLINE, BOT]) {
      const r = rig({ reply: never });
      const got = r.issuer.issue(ask);
      r.clock.advance(1499);
      expect(r.signals[0]!.aborted, ask.mode).toBe(false);
      r.clock.advance(1);
      expect(r.signals[0]!.aborted, ask.mode).toBe(true);
      expect(await got).toEqual({ kind: 'failed', failure: { why: 'no answer in time', status: 0, offline: true } });
    }
  });

  it('the join and the bracket request are aborted the same way', async () => {
    const r = rig({ reply: never });
    const joined = r.issuer.join({ version: CANONICAL_VERSION, profileId: 'p1', declared: DECLARED }, { id: 't1', seed: 42, rules: ONLINE.rules });
    const bracket = r.issuer.bracket({ format: 'single', players: 4 });
    r.clock.advance(1500);
    expect(r.signals.map(s => s.aborted)).toEqual([true, true]);
    expect(await joined).toMatchObject({ kind: 'failed', failure: { why: 'no answer in time' } });
    expect(await bracket).toMatchObject({ ok: false, failure: { why: 'no answer in time' } });
  });

  it('an answer in time clears the deadline: nothing is aborted later', async () => {
    const r = rig();
    expect(await r.issuer.issue(BOT)).toMatchObject({ kind: 'issued', ticket: { id: 't1' } });
    r.clock.advance(5000);
    expect(r.signals[0]!.aborted).toBe(false);
  });

  it('a rejected or throwing request is a failure, never a rejection', async () => {
    const r = rig({ reply: () => Promise.reject(new Error('offline')) });
    expect(await r.issuer.issue(BOT)).toEqual({ kind: 'failed', failure: { why: 'offline', status: 0, offline: true } });
    const t = rig({ reply: () => { throw new Error('boom'); } });
    expect(await t.issuer.issue(BOT)).toMatchObject({ kind: 'failed', failure: { why: 'boom', offline: true } });
  });

  it('only no answer, a network error and a throw count as offline; a refusal or a signed-out seat does not', async () => {
    for (const [status, error, offline] of [[0, 'network', true], [0, 'signed-out', false], [500, 'internal', false], [429, 'too-many-tickets', false], [400, 'unknown-profile', false], [404, 'not-found', false]] as const) {
      const r = rig({ reply: async () => failure(status, error) });
      expect(await r.issuer.issue(BOT), `${status} ${error}`).toEqual({ kind: 'failed', failure: { why: error, status, offline } });
    }
  });
});

describe('the backoff rule of each mode (AC-2)', () => {
  it.each([[null, 60_000], [0, 60_000], [-1, 60_000], [NaN, 60_000], [Infinity, 60_000], [-Infinity, 60_000], [60_001, 60_000], [Number.MAX_VALUE, 60_000], [12_000, 12_000]] as const)(
    '#2440 retry cap: Retry-After %s waits %s ms', async (retryAfterMs, expectedMs) => {
      const r = rig({ reply: async () => ({ ok: false, status: 429, error: 'rate-limited', reason: null, retryAfterMs }) });
      await r.issuer.issue(BOT);
      expect(r.issuer.wanted()).toBe(false);
      r.clock.advance(expectedMs - 1); expect(r.issuer.wanted()).toBe(false);
      r.clock.advance(1); expect(r.issuer.wanted()).toBe(true);
    });

  it('#2440 retry remaining reports the current bounded wait, including the longer outage window', async () => {
    for (const [status, retryAfterMs, initial, remaining] of [[429, 12_000, 12_000, 8_000], [429, Number.MAX_VALUE, 60_000, 56_000], [503, null, 600_000, 596_000]] as const) {
      const r = rig({ reply: async () => ({ ok: false, status, error: 'unavailable', reason: null, retryAfterMs }) });
      expect(r.issuer.retryInMs()).toBe(0);
      await r.issuer.issue(BOT);
      expect(r.issuer.retryInMs()).toBe(initial);
      r.clock.advance(4_000); expect(r.issuer.retryInMs()).toBe(remaining);
      r.clock.advance(600_000); expect(r.issuer.retryInMs()).toBe(0);
    }
  });

  it('#2440 keeps the longest Retry-After when ticket replies overlap', async () => {
    const answers: ((reply: Reply<MatchTicket>) => void)[] = [];
    const r = rig({ reply: () => new Promise(resolve => answers.push(resolve)) });
    const first = r.issuer.issue(BOT), second = r.issuer.issue(BOT);
    answers[0]!({ ok: false, status: 429, error: 'rate-limited', reason: null, retryAfterMs: 12_000 });
    await first;
    answers[1]!({ ok: false, status: 429, error: 'rate-limited', reason: null, retryAfterMs: 2_000 });
    await second;
    r.clock.advance(11_999); expect(r.issuer.wanted()).toBe(false);
    r.clock.advance(1); expect(r.issuer.wanted()).toBe(true);
  });

  it('#2440 waits one minute after a 429 without Retry-After', async () => {
    const r = rig({ reply: async () => failure(429, 'too-many-tickets') });
    await r.issuer.issue(BOT);
    r.clock.advance(59_999); expect(r.issuer.wanted()).toBe(false);
    r.clock.advance(1); expect(r.issuer.wanted()).toBe(true);
  });

  it('#2440 honours a ticket 429 Retry-After instead of the ten-minute outage backoff', async () => {
    const r = rig({ reply: async () => ({ ok: false, status: 429, error: 'rate-limited', reason: null, retryAfterMs: 12_000 }) });
    expect(await r.issuer.issue(BOT)).toMatchObject({ kind: 'failed', failure: { status: 429, retryAfterMs: 12_000 } });
    expect(r.issuer.wanted()).toBe(false);
    r.clock.advance(11_999); expect(r.issuer.wanted()).toBe(false);
    r.clock.advance(1); expect(r.issuer.wanted()).toBe(true);
  });

  const FAILURES: [string, () => Promise<Reply<MatchTicket>>][] = [
    ['404', async () => failure(404, 'not-found')], ['500', async () => failure(500, 'internal')], ['429', async () => failure(429, 'too-many-tickets')],
    ['400', async () => failure(400, 'unknown-profile')], ['network', async () => failure(0, 'network')], ['throw', () => Promise.reject(new Error('x'))], ['timeout', never],
  ];
  const backedOff = async (backsOff: BackoffRule, reply: () => Promise<Reply<MatchTicket>>): Promise<boolean> => {
    const r = rig({ backsOff, reply });
    const got = r.issuer.issue(BOT); r.clock.advance(1500); await got;
    const off = !r.issuer.wanted();
    r.clock.advance(TICKETS_OFF_MS);
    expect(r.issuer.wanted()).toBe(true);
    return off;
  };

  it('online backs off only for routes off; local backs off only for transient failures', async () => {
    for (const [name, reply] of FAILURES) {
      expect(await backedOff(ONLINE_BACKOFF, reply), `online ${name}`).toBe(name === '404');
      expect(await backedOff(LOCAL_BACKOFF, reply), `local ${name}`).toBe(name !== '400');
    }
  });

  // Every wire code is explicitly classified; a new code requires an expectation here.
  const KINDS = {
    invalidTicket: 'final', versionMismatch: 'final', careerUnavailable: 'final', eventUnavailable: 'final',
    unknownProfile: 'final', unknownBracket: 'final', careerLocked: 'final', runOrder: 'final', tooManyTickets: 'transient',
    invalidPassRequest: 'final', invalidJoin: 'final', notFound: 'transient', ticketTaken: 'final', sameAccount: 'final',
    ticketExpired: 'final', ticketVoid: 'final', ticketUnjoined: 'final', ticketUsed: 'final', verifierTimeout: 'transient',
    verifierBusy: 'transient', invalidLog: 'final', logTooLarge: 'final', logTooLong: 'final', invalidCheckpoint: 'final',
    ticketNotOnline: 'final', ticketClosed: 'final', checkpointRegress: 'final', checkpointConflict: 'final',
    checkpointPastEnd: 'final', checkpointAhead: 'final', invalidPublicIdCheck: 'final', ticketStarted: 'final', ticketOnline: 'final',
  } satisfies Record<keyof typeof MATCH_ERROR_CODES, 'final' | 'transient'>;
  it.each(Object.entries(MATCH_ERROR_CODES))('classifies %s without calling a refusal offline (#2210)', async (key, code) => {
    const r = rig({ reply: async () => failure(code.status, code.error) });
    expect(await r.issuer.issue(BOT)).toMatchObject({ kind: 'failed', failure: { why: code.error, offline: false } });
    expect(r.issuer.wanted()).toBe(KINDS[key as keyof typeof KINDS] === 'final');
  });

  it.each([[409, 'version-mismatch', 0], [400, 'career-locked', 0], [503, 'verifier-busy', 600_000], [0, 'network', 600_000]] as const)(
    'measures local backoff for %s %s as %s ms (#2210)', async (status, error, expectedMs) => {
      const r = rig({ reply: async () => failure(status, error) });
      await r.issuer.issue(BOT);
      const actualMs = r.issuer.wanted() ? 0 : TICKETS_OFF_MS;
      expect(actualMs).toBe(expectedMs);
      if (actualMs) {
        r.clock.advance(actualMs - 1); expect(r.issuer.wanted()).toBe(false);
        r.clock.advance(1); expect(r.issuer.wanted()).toBe(true);
      }
    });

  it.each([[408, null, false], [502, null, false], [400, 'future-refusal', true], [0, 'signed-out', true]] as const)(
    'classifies fallback %s %s (wanted: %s)', async (status, error, wanted) => {
      const r = rig({ reply: async () => failure(status, error) });
      await r.issuer.issue(BOT); expect(r.issuer.wanted()).toBe(wanted);
    });

  it('a ticket that differs from the request and a failed join never back off; a failed bracket does', async () => {
    const differs = rig({ reply: async () => ({ ok: true, status: 201, body: ticketOf(BOT, { side: 1 }) }) });
    expect((await differs.issuer.issue(BOT)).kind).toBe('differs');
    expect(differs.issuer.wanted()).toBe(true);
    const join = rig({ reply: async () => failure(404, 'not-found') });
    await join.issuer.join({ version: CANONICAL_VERSION, profileId: 'p1', declared: DECLARED }, { id: 't1', seed: 42, rules: ONLINE.rules });
    expect(join.issuer.wanted()).toBe(true);
    await join.issuer.bracket({ format: 'single', players: 4 });
    expect(join.issuer.wanted()).toBe(false);
  });

  it('a failure on the way to a request counts by the same rule; a seat that cannot call is never wanted', () => {
    const r = rig(), online = rig({ backsOff: ONLINE_BACKOFF });
    r.issuer.failed({ why: 'no profile', status: 0, offline: true }); online.issuer.failed({ why: 'no profile', status: 0, offline: true });
    expect(r.issuer.wanted()).toBe(false);
    expect(online.issuer.wanted()).toBe(true);
    expect(rig({ usable: false }).issuer.wanted()).toBe(false);
  });
});

describe('the request and its reply check', () => {
  it('builds the body of each mode: online without level and frame, a bot with its profile, 2p and tournament with both sides', () => {
    expect(ticketRequest(ONLINE)).toEqual({ version: CANONICAL_VERSION, profileId: 'p0', declared: DECLARED, mode: 'online', rules: { mode: 'online', turbo: false, setsMode: 1, custom: CUSTOM_DEFAULT } });
    const local = { version: CANONICAL_VERSION, declared: DECLARED, level: 2, initialFrame: 77 };
    expect(ticketRequest(BOT)).toEqual({ ...local, mode: 'bot', rules: { mode: 'bot', turbo: false, setsMode: 3, custom: CUSTOM_DEFAULT }, profileId: 'p0' });
    expect(ticketRequest({ ...BOT, profiles: [null, null] })).not.toHaveProperty('profileId');
    const two: TicketAsk = { ...BOT, mode: '2p', profiles: ['p0', 'p1'], declared1: DECLARED_1, bracketId: 'br-9' };
    expect(ticketRequest(two)).toEqual({ ...local, mode: '2p', rules: { mode: '2p', turbo: false, setsMode: 3, custom: CUSTOM_DEFAULT }, profiles: ['p0', 'p1'], declared1: DECLARED_1 });
    expect(ticketRequest({ ...two, mode: 'tournament', profiles: ['p0', null], declared1: null })).toMatchObject({ mode: 'tournament', profiles: ['p0', null], bracketId: 'br-9' });
    expect(ticketRequest({ ...two, mode: 'tournament', profiles: ['p0', null], declared1: null })).not.toHaveProperty('declared1');
  });

  it('sends the career opponent of a bot ask of a profile, which the wire guard admits; none without a profile or for 2p (#1725)', () => {
    const body = ticketRequest({ ...BOT, career: 'sunny' });
    expect(body).toMatchObject({ mode: 'bot', profileId: 'p0', career: 'sunny' });
    expect(isMatchTicketRequest(body)).toBe(true);
    expect(ticketRequest({ ...BOT, profiles: [null, null], career: 'sunny' })).not.toHaveProperty('career');
    expect(ticketRequest({ ...BOT, mode: '2p', profiles: ['p0', 'p1'], declared1: DECLARED_1, career: 'sunny' })).not.toHaveProperty('career');
    expect(ticketRequest(BOT)).not.toHaveProperty('career');
  });

  it('sends the event, exactly its four keys, for an online and a bot ask, and no event key otherwise (#1586)', () => {
    const event = weeklyEventAt(1767571200000), key = { kind: 'event', catalogVersion: 2, weekId: event.weekId, eventId: event.eventId };
    expect(ticketRequest({ ...ONLINE, event: key as never })).toMatchObject({ mode: 'online', event: key });
    expect(ticketRequest({ ...BOT, event: key as never })).toMatchObject({ mode: 'bot', event: key });
    expect(ticketRequest(ONLINE)).not.toHaveProperty('event');
    expect(ticketRequest(BOT)).not.toHaveProperty('event');
  });

  it('a reply fits without echoing the event: a server before #1586 drops it (#1586)', () => {
    const event = weeklyEventAt(1767571200000), ask: TicketAsk = { ...BOT, event: { kind: 'event', catalogVersion: 2, weekId: event.weekId, eventId: event.eventId } };
    expect(ticketFits(ticketOf(ask), ask)).toBe(true);
  });

  it('a reply fits its request only on side 0 with its mode, frame, rules and (local) level', () => {
    for (const ask of [ONLINE, BOT]) expect(ticketFits(ticketOf(ask), ask), ask.mode).toBe(true);
    expect(ticketFits(ticketOf(ONLINE, { initialFrame: 5 }), ONLINE)).toBe(false);
    expect(ticketFits(ticketOf(ONLINE, { rules: { ...ticketOf(ONLINE).rules, level: 9 } }), ONLINE)).toBe(true);   // online names no level
    for (const over of [{ side: 1 as const }, { mode: '2p' as const }, { initialFrame: 78 }, { rules: { ...ticketOf(BOT).rules, level: 3 } }, { rules: { ...ticketOf(BOT).rules, turbo: true } }]) {
      expect(ticketFits(ticketOf(BOT, over), BOT), JSON.stringify(over)).toBe(false);
    }
  });

  it('a joined ticket fits only the host\'s hello: side 1, online, frame 0, its id, seed and rules', () => {
    const e = { id: 't1', seed: 42, rules: ONLINE.rules }, joined = ticketOf(ONLINE, { side: 1 });
    expect(joinFits(joined, e)).toBe(true);
    for (const t of [{ ...joined, id: 't2' }, { ...joined, side: 0 as const }, { ...joined, seed: 43 }, { ...joined, initialFrame: 1 }, { ...joined, rules: { ...joined.rules, setsMode: 3 as const } }]) expect(joinFits(t, e)).toBe(false);
  });
});

describe('one rule equality for tickets and the handshake (AC-3)', () => {
  it('every custom field, turbo and the sets mode count; -0 and NaN compare as values', () => {
    const base = { turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } };
    expect(samePlayRules(base, { ...base, custom: { ...CUSTOM_DEFAULT } })).toBe(true);
    for (const k of Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[]) {
      const v = CUSTOM_DEFAULT[k];
      expect(samePlayRules(base, { ...base, custom: { ...CUSTOM_DEFAULT, [k]: typeof v === 'boolean' ? !v : v + 1 } }), k).toBe(false);
    }
    expect(samePlayRules(base, { ...base, turbo: true })).toBe(false);
    expect(samePlayRules(base, { ...base, setsMode: 3 })).toBe(false);
    expect(samePlayRules({ ...base, custom: { ...CUSTOM_DEFAULT, speed: 0 } }, { ...base, custom: { ...CUSTOM_DEFAULT, speed: -0 } })).toBe(false);
    expect(samePlayRules({ ...base, custom: { ...CUSTOM_DEFAULT, speed: NaN } }, { ...base, custom: { ...CUSTOM_DEFAULT, speed: NaN } })).toBe(true);
  });
});
