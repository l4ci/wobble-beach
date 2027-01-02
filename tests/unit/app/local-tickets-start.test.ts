import { describe, expect, it, vi } from 'vitest';
import type { MatchTicket, TournamentBracket } from '@wobble/shared/protocol';
import { NO_TEAM_TICKET, createLocalTickets, LOCAL_TICKET_DEADLINE_MS, SPARE_MAX_AGE_MS } from '../../../src/app/local-tickets';
import type { Reply, SeatTimers, TicketClient } from '../../../src/app/online/match-ticket';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { failure, marks } from './ticket-reply';
import { selectCareer } from '../../../src/game/career';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { createAppState, type Session } from '../../../src/game/state';
import { selectTeam } from '../../../src/game/team-match';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { newPlayerStats } from '../../../src/tournament/model';
import { nextMatch, startRun } from '../../../src/tournament/run';

/** Start-time ticket rules at the public session boundary, including the wait's continuation. */
const DECLARED = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-24', weekly: '2026-11-23' } };
type IssueRequest = Parameters<TicketClient['issue']>[0];
const seat = (side: 0 | 1) => side === 0 ? 'p0' : 'p1';
function session(mode: Session['mode'] = 'bot'): Session {
  const rng = seededRng(5), s = createAppState({ createFxState, rng }).session;
  s.mode = mode; s.level = 2; s.match.frame = 777; s.attract = null;
  s.custom = { ...CUSTOM_DEFAULT }; s.turbo = false; s.setsMode = 1;
  if (mode === 'tournament') {
    for (const device of ['wasd', 'arrows'] as const) s.tour.players.push({ name: device, color: 'Orange', device, profileId: null, stats: newPlayerStats() });
    startRun(s.tour, rng); nextMatch(s.tour); s.tour.bracketId = 'br-1';
  }
  return s;
}
const ticketFor = (req: IssueRequest, id = 't1'): MatchTicket => ({ id, side: 0, mode: req.mode, seed: 424242, initialFrame: req.initialFrame, version: CANONICAL_VERSION, expiresAt: 1,
  declared: DECLARED, rules: { mode: req.mode, turbo: req.rules.turbo, setsMode: req.rules.setsMode, level: req.level, custom: { ...req.rules.custom }, ...(req.personality ? { personality: req.personality } : {}) } } as MatchTicket);
const tick = () => new Promise<void>(r => setTimeout(r, 0));

/** A `LocalTickets` on a fake client whose answers the test hands out by hand (`answer`), and timers it fires by hand. */
function rig(opts: { usable?: boolean } = {}) {
  let now = 1000, timerId = 0;
  const due = new Map<number, () => void>();
  const timers: SeatTimers & { fire(): void; fireOne(h: number): void; count(): number } = {
    set(fn) { due.set(++timerId, fn); return timerId; }, clear(h) { due.delete(h as number); },
    fire() { const fns = [...due.values()]; due.clear(); for (const fn of fns) fn(); },
    fireOne(h) { const fn = due.get(h); due.delete(h); fn?.(); }, count: () => timerId,
  };
  const asked: IssueRequest[] = [], answers: ((reply: Reply<MatchTicket>) => void)[] = [], brackets: ((reply: Reply<TournamentBracket>) => void)[] = [];
  const client: TicketClient = {
    usable: () => opts.usable ?? true,
    issue: req => { asked.push(req); return new Promise(res => { answers.push(res); }); },
    bracket: () => new Promise(res => { brackets.push(res); }),
    join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), status: vi.fn(), publicId: vi.fn(), submit: vi.fn(), ...marks(), register: vi.fn(),
  };
  const tickets = createLocalTickets({ client, now: () => now, declared: () => DECLARED, account: () => 'acc-a', log: { info: () => {}, warn: () => {} }, timers });
  /** Answers the oldest unanswered ticket request with a matching server ticket. */
  let answered = 0;
  const answer = async (id = 't1') => { answers.shift()!({ ok: true, status: 201, body: ticketFor(asked[answered++]!, id) }); await tick(); };
  const s = session();
  const start = (live = true) => tickets.start(s, seat, () => live);
  const prime = () => { start(false); }; // request a ticket without consuming the start continuation
  return { s, start, prime, tickets, timers, asked, answers, brackets, answer, advance: (ms: number) => { now += ms; } };
}
/** Whether `p` has settled by now. */
async function settled(p: Promise<void>): Promise<boolean> {
  let done = false; void p.then(() => { done = true; }); await tick(); return done;
}

describe('a match start and its ticket, from a session (#1540)', () => {
  it.each([[false, 429, 12_000, 12_000, 8_000], [true, 503, null, 600_000, 596_000]] as const)(
    '#2440 retry remaining accompanies a blocked start (career: %s, status: %s)', async (career, status, retryAfterMs, initial, remaining) => {
      const r = rig();
      if (career) selectCareer(r.s, CAREER_OPPONENTS[0]!.id);
      const start = r.start(false);
      expect(start.kind).toBe('wait');
      if (start.kind !== 'wait') throw new Error('expected ticket wait');
      r.answers.shift()!({ ok: false, status, error: 'unavailable', reason: null, retryAfterMs });
      await start.until;
      expect(start.resume()).toEqual({ kind: 'now', ticket: null, unpaid: false, blocked: true, refusal: 'unavailable', retryInMs: initial });
      r.advance(4_000);
      expect(r.start(false)).toMatchObject({ blocked: true, retryInMs: remaining });
      expect(r.asked, 'retrying during the wait sends no extra request').toHaveLength(1);
    });

  it('outside a ticket mode (or in the attract match) a start goes ahead at once, asks nothing and pays as ever', () => {
    const r = rig();
    r.s.mode = 'bots';
    expect(r.start()).toEqual({ kind: 'now', ticket: null, unpaid: false });
    r.s.mode = 'bot'; r.s.attract = { prevMode: 'bot' };
    expect(r.start()).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(r.asked).toHaveLength(0);
  });

  it('a live start without a ticket at hand waits for the one it asks for, then plays on it', async () => {
    const r = rig();
    const a = r.start();
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    expect(r.asked).toHaveLength(1);
    await r.answer();
    expect(await settled(a.until)).toBe(true);
    expect(a.resume()).toEqual({ kind: 'now', ticket: { id: 't1', seed: 424242, initialFrame: 777, weekendFactor: 1 }, unpaid: false });
    expect(r.asked, 'the rematch ticket is asked next').toHaveLength(2);
  });

  it('a fitting ticket at hand starts at once, live or not, and asks for the next one', async () => {
    const r = rig();
    r.prime(); await r.answer();
    expect(r.start()).toMatchObject({ kind: 'now', ticket: { id: 't1' }, unpaid: false });
    expect(r.asked).toHaveLength(2);
  });

  it('a signed-in bot start waits for verification before economy cutover too, while a guest stays synchronous', async () => {
    const r = rig(), start = r.start(false);
    expect(start.kind).toBe('wait');
    if (start.kind !== 'wait') throw new Error('expected ticket wait');
    expect(r.asked).toHaveLength(1);
    await r.answer();
    await start.until;
    expect(start.resume()).toMatchObject({ kind: 'now', ticket: { id: 't1' }, unpaid: false });
    const guest = rig({ usable: false });
    expect(guest.start(false)).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(guest.asked).toHaveLength(0);
  });

  it('guests keep their no-ticket fallback while a signed-in bot start in backoff is blocked', async () => {
    const guest = rig({ usable: false });
    expect(guest.start()).toEqual({ kind: 'now', ticket: null, unpaid: true });
    const guests = rig();
    expect(guests.tickets.start(session('2p'), () => null, () => true)).toEqual({ kind: 'now', ticket: null, unpaid: true });
    expect(guest.asked.length + guests.asked.length).toBe(0);
    const refused = rig();
    refused.prime(); refused.answers.shift()!(failure(429, 'too-many-tickets')); await tick();
    expect(refused.start(), 'in the backoff').toEqual({ kind: 'now', ticket: null, unpaid: false, blocked: true, refusal: 'too-many-tickets', retryInMs: 60_000 });
    expect(refused.asked).toHaveLength(1);
  });

  it('after an offline failure a regular bot can practice unpaid even when not live; a guests-only 2p start pays as ever', async () => {
    const r = rig();
    r.prime(); r.answers.shift()!(failure(0, 'network')); await tick();
    expect(r.start(false)).toEqual({ kind: 'now', ticket: null, unpaid: true });
    expect(r.tickets.start(session('2p'), () => null, () => false)).toEqual({ kind: 'now', ticket: null, unpaid: false });
  });

  it('a wait ends at the deadline without an answer; regular bot practice is unpaid and the late answer is never used', async () => {
    const r = rig();
    const a = r.start();
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    expect(await settled(a.until)).toBe(false);
    r.timers.fire();
    expect(await settled(a.until)).toBe(true);
    expect(a.resume()).toEqual({ kind: 'now', ticket: null, unpaid: true });
    await r.answer('late'); r.advance(1);
    expect(r.start(false), 'the late ticket is not a spare').toMatchObject({ ticket: null });
  });

  it('each start has one deadline: the wait sets one timer of its own and ends on it even while a later request runs', async () => {
    const r = rig();
    // the tournament plan's chain: the bracket request, then on its reply the first ticket request
    r.s.mode = 'tournament'; r.s.tour = session('tournament').tour; delete r.s.tour.bracketId;
    r.tickets.primeTournament(r.s, seat);
    const before = r.timers.count();
    const a = r.start();
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    expect(r.timers.count() - before, 'the start deadline').toBe(1);
    expect(LOCAL_TICKET_DEADLINE_MS).toBe(1_500);
    r.brackets[0]!({ ok: true, status: 201, body: { bracketId: 'br-1', format: 'single', players: 2 } });
    await tick();
    expect(r.asked, 'the ticket request started on the bracket reply').toHaveLength(1);
    expect(await settled(a.until), 'the wait goes on for it').toBe(false);
    r.timers.fireOne(before + 1);   // only the start's deadline: the ticket request is still running
    expect(await settled(a.until)).toBe(true);
  });

  it('a stale ticket at hand is not used: the live start waits for a fresh one', async () => {
    const r = rig(), first = r.start();
    if (first.kind !== 'wait') throw new Error('expected a waiting start');
    await r.answer('first'); await first.until; first.resume();
    await r.answer('old');                                     // the spare of the rematch: no start marked it (a marked one stays usable, #2773)
    r.advance(SPARE_MAX_AGE_MS);
    const a = r.start();
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    await r.answer('fresh');
    expect(a.resume()).toMatchObject({ ticket: { id: 'fresh' } });
  });

  it('a live tournament start asks for its ticket now and waits for it; a start that is not live asks nothing', async () => {
    const r = rig(); r.s.mode = 'tournament'; r.s.tour = session('tournament').tour;
    const a = r.start();
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    expect(r.asked[0]).toMatchObject({ mode: 'tournament', bracketId: 'br-1' });
    await r.answer();
    expect(a.resume()).toMatchObject({ ticket: { id: 't1' } });
    expect(r.asked, 'a tournament take asks for no rematch ticket').toHaveLength(1);
    const calm = rig(); calm.s.mode = 'tournament'; calm.s.tour = session('tournament').tour;
    expect(calm.start(false)).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(calm.asked).toHaveLength(0);
  });

  it('a live start without a request waits for the bracket in flight', async () => {
    const r = rig();
    r.s.mode = 'tournament'; r.s.tour = session('tournament').tour; delete r.s.tour.bracketId;
    r.tickets.primeTournament(r.s, () => null);
    const a = r.tickets.start(r.s, () => null, () => true);
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    r.brackets[0]!({ ok: true, status: 201, body: { bracketId: 'br-1', format: 'single', players: 2 } });
    expect(await settled(a.until)).toBe(true);
  });

  it('a live tournament start after the plan primed its ticket waits for that request and sends no second one', async () => {
    const r = rig(); r.s.mode = 'tournament'; r.s.tour = session('tournament').tour;
    r.tickets.primeTournament(r.s, seat);   // the tournament plan
    const a = r.start();
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    expect(r.asked, 'no second request').toHaveLength(1);
    await r.answer();
    expect(await settled(a.until)).toBe(true);
    expect(a.resume()).toMatchObject({ ticket: { id: 't1' }, unpaid: false });
    expect(r.asked).toHaveLength(1);
  });

  it('a stale primed tournament ticket makes the live start ask exactly once more and wait for it', async () => {
    const r = rig(); r.s.mode = 'tournament'; r.s.tour = session('tournament').tour;
    r.tickets.primeTournament(r.s, seat); await r.answer('old');
    r.advance(SPARE_MAX_AGE_MS);   // a long look at the bracket
    const a = r.start();
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    expect(r.asked, 'one new request').toHaveLength(2);
    await r.answer('fresh');
    expect(a.resume()).toMatchObject({ ticket: { id: 'fresh' } });
    expect(r.asked).toHaveLength(2);
  });

  it('a live bot start whose next draw differs asks for its own ticket, starts paid on it, then asks for the next one (#1920)', async () => {
    const r = rig();
    r.s.personalityDraws = [['classic', 'lobber'], ['classic', 'smasher']];
    const a = r.start();
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    expect(r.asked, 'the ticket of this start').toHaveLength(1);
    expect(r.asked[0]).toMatchObject({ personality: ['classic', 'lobber'] });
    await r.answer();
    expect(await settled(a.until)).toBe(true);
    expect(a.resume()).toMatchObject({ kind: 'now', ticket: { id: 't1' }, unpaid: false });
    expect(r.asked, 'then the spare for the next match').toHaveLength(2);
    expect(r.asked[1]).toMatchObject({ personality: ['classic', 'smasher'] });
  });

  it('custom rules with a Classic next draw (a ticket without personality) still start paid on this start\'s ticket (#1920)', async () => {
    const r = rig();
    r.s.turbo = true; r.s.custom = { ...CUSTOM_DEFAULT, on: true, gravity: 1.4, jump: 1.2 };
    r.s.personalityDraws = [['classic', 'lobber'], ['classic', 'classic']];
    const a = r.start();
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    expect(r.asked[0]).toMatchObject({ personality: ['classic', 'lobber'] });
    await r.answer();
    expect(a.resume()).toMatchObject({ ticket: { id: 't1' }, unpaid: false });
    expect(r.asked).toHaveLength(2);
    expect(r.asked[1], 'the Classic spare sends no personality').not.toHaveProperty('personality');
  });

  it('a live start waits out a request in flight for the next match, then asks for its own ticket (#1920)', async () => {
    const r = rig();
    r.s.personalityDraws = [['classic', 'lobber'], ['classic', 'smasher']];
    r.s.personalityDraws[0] = ['classic', 'smasher']; r.prime();
    r.s.personalityDraws[0] = ['classic', 'lobber']; // a spare for another draw still in flight
    const a = r.start();
    expect(a.kind).toBe('wait');
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    await r.answer('other');
    expect(r.asked, 'its own ticket, asked when the other one is in').toHaveLength(2);
    expect(r.asked[1]).toMatchObject({ personality: ['classic', 'lobber'] });
    await r.answer('own');
    expect(await settled(a.until)).toBe(true);
    expect(a.resume()).toMatchObject({ ticket: { id: 'own' }, unpaid: false });
  });

  it('cancelling while another draw is in flight drops its late ticket and sends no follow-up request (#2314)', async () => {
    const r = rig();
    r.s.personalityDraws[0] = ['classic', 'smasher']; r.prime();
    r.s.personalityDraws[0] = ['classic', 'classic'];
    const answer = r.start();
    expect(answer.kind).toBe('wait');
    if (answer.kind !== 'wait') throw new Error('expected a waiting start');
    answer.cancel?.();
    await r.answer('late');
    expect(r.asked, 'a cancelled start must not ask for its own ticket later').toHaveLength(1);
    expect(await settled(answer.until)).toBe(true);
    r.s.personalityDraws[0] = ['classic', 'smasher'];
    expect(r.start().kind, 'the cancelled late spare was released').toBe('wait');
    expect(r.asked).toHaveLength(2);
  });

  it.each(['rules', 'seat', 'live'] as const)('resume reads changed %s instead of using an obsolete start snapshot', async change => {
    const r = rig();
    let profile = 'p0', live = true;
    // 2p retains the unpaid fallback; a signed-in bot needs verification in either economy mode.
    if (change === 'live') r.s.mode = '2p';
    const a = r.tickets.start(r.s, side => side === 0 ? profile : null, () => live);
    if (a.kind !== 'wait') throw new Error('expected a waiting start');
    await r.answer('obsolete');
    await a.until;
    if (change === 'seat') profile = 'p-new';
    else r.s.turbo = true;
    if (change === 'live') live = false;
    if (change === 'live') {
      expect(a.resume()).toEqual({ kind: 'now', ticket: null, unpaid: false });
      expect(r.asked[1]).toMatchObject({ profiles: [profile, null], rules: { turbo: true } });
    } else {
      expect(a.resume()).toEqual({ kind: 'now', ticket: null, unpaid: false, blocked: true, refusal: 'verifier-busy' });
      expect(r.asked, 'a blocked continuation must not prefetch').toHaveLength(1);
      const retry = r.tickets.start(r.s, side => side === 0 ? profile : null, () => live);
      expect(retry.kind).toBe('wait');
      if (retry.kind !== 'wait') throw new Error('expected fresh ticket wait');
      expect(r.asked[1]).toMatchObject({ profileId: profile, rules: { turbo: r.s.turbo } });
      await r.answer('fresh');
      await retry.until;
      expect(retry.resume()).toMatchObject({ ticket: { id: 'fresh' }, unpaid: false });
    }
  });

});

// The server knows no ticket for two against two, and the match counts nowhere. A signed-in player must not be refused for it.
describe('a local match of two against two (#3327)', () => {
  const ALONE = [true, true, true, false] as const, FRIEND = [false, true, true, false] as const;
  const team = (bots: typeof ALONE | typeof FRIEND, own: 0 | 3 | null = 3) => { const s = session(); selectTeam(s, [...bots], 2, { from: 'solo', own }); return s; };
  const mine = (side: 0 | 1) => side === 0 ? 'p0' : null;
  const refused = (status: number, error: string | null = null): Reply<MatchTicket> => ({ ok: false, status, error, reason: null, retryAfterMs: null });
  const waits = (r: ReturnType<typeof rig>, s: Session, live = true) => {
    const a = r.tickets.start(s, mine, () => live);
    if (a.kind !== 'wait') throw new Error('the start did not wait for its ticket');
    return a;
  };
  /** The ticket a server that knows such a match gives back. */
  const fitting = (req: IssueRequest): MatchTicket => ({ ...ticketFor(req), rules: { ...ticketFor(req).rules, moves: req.rules.moves, team: req.rules.team } }) as MatchTicket;

  it.each([['alone', ALONE, 'bot'], ['with a friend', FRIEND, '2p']] as const)('%s: waits for its ticket, which names the line-up and the own place, and plays on it', async (_name, bots, mode) => {
    for (const live of [true, false]) {
      const r = rig(), s = team(bots), wait = waits(r, s, live);
      await tick();
      expect(r.asked[0]).toMatchObject({ mode, level: 2, rules: { mode, team: { v: 1, bots, own: 3 } }, ...(mode === 'bot' ? { profileId: 'p0' } : { profiles: ['p0', null] }) });
      r.answers.shift()!({ ok: true, status: 201, body: fitting(r.asked[0]!) });
      await wait.until;
      expect(wait.resume()).toMatchObject({ kind: 'now', ticket: { id: 't1' }, unpaid: false });
    }
  });

  it.each<[string, (r: ReturnType<typeof rig>) => void, string | undefined]>([
    ['a server from before it drops the line-up', r => { r.answers.shift()!({ ok: true, status: 201, body: ticketFor(r.asked[0]!) }); }, NO_TEAM_TICKET],
    ['a server from before it refuses the request', r => { r.answers.shift()!(refused(400, 'invalid-ticket')); }, 'invalid-ticket'],
    ['a server that fails', r => { r.answers.shift()!(refused(503, 'unavailable')); }, NO_TEAM_TICKET],
    ['no connection', r => { r.answers.shift()!(refused(0)); }, undefined],
    ['no answer in time', r => { r.timers.fire(); }, undefined],
  ])('starts all the same and says that it pays nothing: %s', async (_name, reply, refusal) => {
    for (const bots of [ALONE, FRIEND]) for (const live of [true, false]) {
      const r = rig(), wait = waits(r, team(bots), live);
      await tick();
      reply(r); await wait.until; await tick();
      const now = wait.resume();
      expect(now).toMatchObject({ kind: 'now', ticket: null, unpaid: true });
      expect(now.blocked).toBeUndefined();
      if (bots === FRIEND || refusal !== NO_TEAM_TICKET) expect(now.refusal).toBe(refusal);
      else expect(now.refusal).toBeDefined();
    }
  });

  it('keeps the shadow rewards where the server verifies nothing, as a bot match does', async () => {
    const r = rig(), wait = waits(r, team(ALONE), false);
    await tick();
    r.answers.shift()!(refused(404)); await wait.until;
    expect(wait.resume()).toEqual({ kind: 'now', ticket: null, unpaid: false });
  });

  it('starts at once and asks for nothing between guests, or without an account', () => {
    const r = rig(), out = rig({ usable: false });
    expect(r.tickets.start(team(FRIEND, null), () => null, () => false)).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(out.tickets.start(team(ALONE), mine, () => false)).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect([...r.asked, ...out.asked]).toEqual([]);
  });

  it('never plays on the ticket of another line-up or place', async () => {
    const r = rig(), wait = waits(r, team(ALONE));
    await tick();
    r.answers.shift()!({ ok: true, status: 201, body: fitting(r.asked[0]!) }); await wait.until;
    const s = session(); selectTeam(s, [false, true, true, true], 2);
    expect(r.tickets.start(s, mine, () => true).kind).toBe('wait');
  });
});
