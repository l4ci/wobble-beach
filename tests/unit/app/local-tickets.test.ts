import { LocalRecord } from '../../../src/game/local-record';
import { selectCareer } from '../../../src/game/career';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { describe, expect, it, vi } from 'vitest';
import type { MatchVerdict, MatchTicket, MatchTicketRequest, TournamentBracket, TournamentBracketRequest, TournamentRegistrationReply } from '@wobble/shared/protocol';
import { createFxState } from '../../../src/fx/state';
import * as G from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { createSessionFacade } from '../../../src/app/session-facade';
import { createLocalTickets, LOCAL_TICKET_DEADLINE_MS, SPARE_MAX_AGE_MS, REGISTER_RETRY_MS, type LocalTickets, type UnsentLocal } from '../../../src/app/local-tickets';
import { matchAwards } from '../../../src/app/settlement';
import { createServerEconomy } from '../../../src/app/server-economy';
import { readResultQueue } from '../../../src/storage/account-economy';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { ruleInputs } from '../../../src/game/match-rules';
import { TICKETS_OFF_MS, type Reply, type SeatTimers, type TicketClient } from '../../../src/app/online/match-ticket';
import { failure, marks } from './ticket-reply';
import type { GameAwardView } from '../../../src/profile/economy';
import { seededRng } from '../../../src/sim/rng';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { selectWeeklyEvent } from '../../../src/game/weekly-event';
import { clearMatchVariant } from '../../../src/game/match-variant';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';
import { COLOR_NAMES } from '../../../src/data/colors';
import { newPlayerStats } from '../../../src/tournament/model';
import { nextMatch, startRun } from '../../../src/tournament/run';

const noop = () => {};
const DECLARED = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-24', weekly: '2026-11-23' } };
const ticketFor = (app: ReturnType<typeof createAppState>, over: Partial<MatchTicket> = {}): MatchTicket => {
  const s = app.session;
  return { id: 't1', side: 0, mode: s.mode as 'bot', seed: 424242, initialFrame: s.match.frame, version: CANONICAL_VERSION, expiresAt: 1, declared: DECLARED,
    rules: { mode: s.mode as 'bot', turbo: s.turbo, setsMode: s.setsMode, level: s.level, custom: { ...s.custom } }, ...over };
};

/** Timers the test runs by hand. */
function manualTimers(): SeatTimers & { fire(): void } {
  let next = 0;
  const due = new Map<number, () => void>();
  return { set(fn) { due.set(++next, fn); return next; }, clear(h) { due.delete(h as number); }, fire() { const fns = [...due.values()]; due.clear(); for (const fn of fns) fn(); } };
}

function rig(opts: { live?: boolean; start?: LocalTickets['start']; usable?: boolean; issue?: (req: MatchTicketRequest) => Promise<Reply<MatchTicket>>; mode?: 'bot' | 'bots' | '2p' | 'tournament'; withTickets?: boolean; declared?: (side: 0 | 1) => typeof DECLARED; submit?: () => Promise<Reply<MatchVerdict>>; register?: () => Promise<Reply<TournamentRegistrationReply>>; bracket?: (req: TournamentBracketRequest) => Promise<Reply<TournamentBracket>> } = {}) {
  const rng = seededRng(5), app = createAppState({ createFxState, rng }), s = app.session;
  s.mode = opts.mode ?? 'bot'; s.streaks[s.level] = { cur: 0, best: 0 };
  s.devs = ['wasd', 'arrows'];
  let now = 1000, account: string | null = 'acc-a';
  const claims: [typeof DECLARED, typeof DECLARED] = [DECLARED, DECLARED];
  const requests: Record<string, unknown>[] = [], signals: AbortSignal[] = [];
  const submits: unknown[] = [], registrations: unknown[] = [], brackets: TournamentBracketRequest[] = [];
  const ticketMarks = marks();
  const client: TicketClient = {
    usable: () => opts.usable ?? true,
    issue: (req, o) => { requests.push(req as unknown as Record<string, unknown>); if (o?.signal) signals.push(o.signal); return (opts.issue ?? (async () => ({ ok: true as const, status: 201, body: ticketFor(app) })))(req); },
    join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), status: vi.fn(), publicId: vi.fn(),
    submit: async (...a) => { submits.push(a); return (opts.submit ?? (async () => ({ ok: false as const, status: 0, error: 'network', reason: null, retryAfterMs: null })))(); },
    bracket: async req => { brackets.push(req); return (opts.bracket ?? (async () => ({ ok: true as const, status: 201, body: { bracketId: 'br-1', format: req.format, players: req.players } })))(req); },
    ...ticketMarks, register: async req => { registrations.push(req); return (opts.register ?? (async () => ({ ok: true as const, status: 200, body: { status: 'booked' as const } })))() as never; },
  };
  const timers = manualTimers(), logs: string[] = [], ended = vi.fn(), unsent = vi.fn(), settled = vi.fn(), careerWon = vi.fn(), refused = vi.fn(), offlineStart = vi.fn(), startRefused = vi.fn(), runRefused = vi.fn(), runWaits = vi.fn();
  const tickets = createLocalTickets({ client, now: () => now, declared: opts.declared ?? (side => claims[side]), account: () => account, log: { info: l => logs.push(l), warn: l => logs.push(l) }, timers, unsent: { awards: () => matchAwards(s), queue: unsent }, settled, careerWon, refused });
  const profiles: ({ id: string } | null)[] = [null, null];
  const deps: G.SessionDeps = {
    rng, profileOf: i => profiles[i] as ReturnType<G.SessionDeps['profileOf']>, burstConfetti: noop, buzz: noop, tourRecord: noop, recordGiveUp: noop, recordProfileGame: noop, saveStreak: noop,
    openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop, ticketEnded: ended,
  };
  const announced: boolean[] = [], waits: boolean[] = [];
  const facade = createSessionFacade({
    app, deps: () => deps, navigation: () => ({ changed: r => { announced.push(!!r); } }), game: G, rerollAfterQuit: noop, afterMainMenu: noop,
    seatProfile: i => profiles[i] as never, offlineStart, startRefused, runRefused, runWaits,
    // the economy is live for a seated profile (#1540): the wire asks the economy service; a guest seat never is
    live: () => !!opts.live && profiles.some(p => p !== null), startWait: on => { waits.push(on); },
    ...(opts.withTickets === false ? {} : { tickets: opts.start ? { ...tickets, start: opts.start } : tickets }),
  });
  if (s.mode === 'tournament') {
    for (const dev of ['wasd', 'arrows'] as const) s.tour.players.push({ name: dev, color: dev === 'wasd' ? 'Orange' : COLOR_NAMES.find(c => c !== 'Orange')!, device: dev, profileId: null, stats: newPlayerStats() });
    startRun(s.tour, rng); nextMatch(s.tour);
  }
  return { app, s, rng, deps, facade, tickets, marks: ticketMarks, seatOf: (side: 0 | 1) => profiles[side]?.id ?? null, requests, signals, submits, registrations, brackets, timers, logs, ended, unsent, settled, careerWon, refused, offlineStart, startRefused, runRefused, runWaits, announced, waits, advance: (ms: number) => { now += ms; }, setProfile: (id: string | null, side: 0 | 1 = 0) => { profiles[side] = id === null ? null : { id }; },
    setDeclared: (d: typeof DECLARED, side: 0 | 1 = 0) => { claims[side] = d; }, setAccount: (a: string | null) => { account = a; } };
}
const tick = () => new Promise<void>(r => setTimeout(r, 0));

const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
function sinksOf(r: ReturnType<typeof rig>): G.TickDeps['sinks'] {
  return { hud: r.s.hud, faces: r.s.faces, mode: () => r.s.mode, rand: () => 0, lost: () => false, blobColor: (i: 0 | 1) => r.s.match.blobs[i].color, nameOf: (i: 0 | 1) => r.s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop, buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: (w: 0 | 1) => G.gameOver(r.app, w, r.s.match.stats, r.deps), onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop } as unknown as G.TickDeps['sinks'];
}
/** Ends the running match and asks for the rematch, as the game-over screen does. */
/** Starts the rematch and lets a start mark answer (#2706): a start on a ticket waits for its seed. */
async function rematch(r: ReturnType<typeof rig>): Promise<void> { r.s.match.phase = 'over'; r.facade.startOrRestart(); await tick(); }

describe('local bot match tickets (#1346 slice 1)', () => {
  it.each(['bot', '2p', 'tournament'] as const)('pins the device factor for %s and leaves it unchanged on resume', mode => {
    const r = rig({ withTickets: false, mode });
    let factor = 2;
    r.deps.weekendFactor = () => factor;
    r.facade.startMatch();
    expect(r.s).toHaveProperty('weekendFactor', 2);
    factor = 1;
    r.facade.pauseGame(); r.facade.resumeGame();
    expect(r.s).toHaveProperty('weekendFactor', 2);
    r.facade.newGame();
    expect(r.s).toHaveProperty('weekendFactor', 1);
  });

  it('pins the same factor for a weekly event match', () => {
    const r = rig({ withTickets: false });
    const event = weeklyEventAt(Date.UTC(2026, 10, 28, 12))!;
    selectWeeklyEvent(r.s, event, r.s.level);
    r.deps.weekendFactor = () => 2;
    r.facade.startMatch();
    clearMatchVariant(r.s);
    expect(r.s).toHaveProperty('weekendFactor', 2);
  });

  it('pins a cached ticket server factor even when the device has crossed Monday', async () => {
    const r = rig({ issue: async () => ({ ok: true, status: 201, body: { ...ticketFor(r.app), weekendFactor: 2 } }) });
    r.deps.weekendFactor = () => 1;
    r.facade.startMatch();
    await tick();
    await rematch(r);
    expect(r.s.record?.ticket?.id).toBe('t1');
    expect(r.s).toHaveProperty('weekendFactor', 2);
  });

  it('a guest or a start without a ticket client stays synchronous and draws the seed exactly as before', () => {
    const plain = rig({ withTickets: false }), guest = rig({ usable: false });
    plain.facade.startMatch(); guest.facade.startMatch();
    expect(plain.s.matchIdentity).toBe(1); expect(guest.s.matchIdentity).toBe(1);
    expect(guest.requests).toHaveLength(0);
    expect(guest.s.record!.rng!.state()).toBe(plain.s.record!.rng!.state());
    expect(guest.rng.next()).toBe(plain.rng.next());
    expect(guest.s.record?.ticket ?? null).toBeNull();
    const none = createLocalTickets({ client: null, now: () => 0, declared: () => DECLARED, account: () => null, log: { info: noop, warn: noop } });
    expect(none.start(plain.s, () => null, () => false)).toEqual({ kind: 'now', ticket: null, unpaid: false });
  });

  it('a bot start without a seated profile stays synchronous with a hanging ticket request', () => {
    const plain = rig({ withTickets: false }), r = rig({ issue: () => new Promise(() => {}) });
    r.facade.startMatch(); plain.facade.startMatch();
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.match.phase).toBe(plain.s.match.phase);
    expect(r.s.record?.ticket ?? null).toBeNull();
    // the seed is drawn exactly as without tickets
    expect(r.s.record!.rng!.state()).toBe(plain.s.record!.rng!.state());
    const frame = r.s.match.frame;
    G.tickGame(r.app, { rng: seededRng(1), controls: () => [idle, idle], updateDecor: noop, sinks: sinksOf(r) });
    expect(r.s.match.frame).toBe(frame + 1);
    expect(r.announced).toEqual([false]);
  });

  it('review 2: a ticket request that throws or rejects never blocks a start', async () => {
    const threw = rig({ declared: () => { throw new Error('no profile'); } });
    const rejected = rig({ issue: () => Promise.reject(new Error('offline')) });
    for (const r of [threw, rejected]) {
      r.facade.startMatch();
      expect(r.s.matchIdentity).toBe(1);
      await tick();
      await rematch(r);
      expect(r.s.matchIdentity).toBe(2);
      await tick();
      r.s.match.phase = 'over'; r.facade.startOrRestart();
      expect(r.s.matchIdentity).toBe(3);
      expect(r.s.record?.ticket ?? null).toBeNull();
    }
  });

  // The backoff of each failure kind is tested at the issuer (ticket-issuer.test.ts); this is the wiring of the local one.
  it('review 3, #1599 AC-1: a slow ticket request is aborted at its deadline and sets the backoff, and no start waits for it', async () => {
    const slow = rig({ issue: () => new Promise(() => {}) });
    slow.facade.startMatch(); expect(slow.s.matchIdentity).toBe(1);
    expect(slow.signals).toHaveLength(1);
    expect(slow.signals[0]!.aborted).toBe(false);
    slow.timers.fire(); await tick();
    expect(slow.signals[0]!.aborted).toBe(true);
    expect(slow.logs.some(l => l.includes('no answer in time'))).toBe(true);
    expect(LOCAL_TICKET_DEADLINE_MS).toBe(1500);
    await rematch(slow);
    expect(slow.s.matchIdentity).toBe(2);
    expect(slow.requests).toHaveLength(1);
    slow.advance(TICKETS_OFF_MS); await rematch(slow);
    expect(slow.requests).toHaveLength(2);
  });

  it('the next start plays on the ticket fetched during the previous one: its seed and frame', async () => {
    const r = rig(); r.s.match.frame = 777;
    r.facade.startMatch();
    expect(r.s.matchIdentity).toBe(1); expect(r.s.record?.ticket ?? null).toBeNull();
    expect(r.requests).toEqual([expect.objectContaining({ version: CANONICAL_VERSION, mode: 'bot', level: r.s.level, initialFrame: 777, declared: DECLARED, rules: { mode: 'bot', turbo: r.s.turbo, setsMode: r.s.setsMode, custom: r.s.custom } })]);
    await tick();
    r.s.match.frame = 900;
    await rematch(r);
    expect(r.s.matchIdentity).toBe(2);
    expect(r.s.match.frame).toBe(777);
    expect(r.s.record?.ticket ?? null).toEqual({ id: 't1', frames: [] });
    expect(r.requests).toHaveLength(2);   // the following start's ticket is on its way
  });

  it('a fetched ticket for other rules, another level or another profile is not used', async () => {
    for (const [change, waitsForProfile] of [
      [(r: ReturnType<typeof rig>) => { r.s.turbo = !r.s.turbo; }, false],
      [(r: ReturnType<typeof rig>) => { r.s.level = r.s.level === 1 ? 2 : 1; r.s.streaks[r.s.level] = { cur: 0, best: 0 }; }, false],
      [(r: ReturnType<typeof rig>) => { r.setProfile('other'); }, true],
    ] as const) {
      const r = rig();
      r.facade.startMatch(); await tick();
      change(r);
      r.s.match.phase = 'over'; r.facade.startOrRestart();   // checked before any wait ends
      expect(r.s.matchIdentity).toBe(waitsForProfile ? 1 : 2); expect(r.s.record?.ticket ?? null).toBeNull();
      expect(r.requests[1]).toMatchObject({ rules: { turbo: ruleInputs(r.s).turbo }, ...(waitsForProfile ? { profileId: 'other' } : {}) });
      if (waitsForProfile) {
        expect(r.facade.starting()).toBe(true);
        await tick();
        expect(r.s.matchIdentity).toBe(2);
        expect(r.s.record?.ticket?.id).toBe('t1');
      }
    }
  });

  it('#1586: an event bot start asks with the four event keys, an ordinary start with none', () => {
    const event = weeklyEventAt(1767571200000);
    const plain = rig(); plain.facade.startMatch();
    expect(plain.requests[0]).not.toHaveProperty('event');
    const r = rig(); selectWeeklyEvent(r.s, event, r.s.level); r.facade.startMatch();
    expect(r.requests[0]).toMatchObject({ mode: 'bot', event: { kind: 'event', catalogVersion: 2, weekId: event.weekId, eventId: event.eventId } });
    expect(Object.keys((r.requests[0] as { event: object }).event).sort()).toEqual(['catalogVersion', 'eventId', 'kind', 'weekId']);
  });

  it('#1586: a spare fetched for an ordinary match never serves an event match, and the other way round', async () => {
    const event = weeklyEventAt(1767571200000);
    const a = rig(); a.facade.startMatch(); await tick();
    selectWeeklyEvent(a.s, event, a.s.level);
    await rematch(a);
    expect(a.s.record?.ticket ?? null).toBeNull();
    expect(a.requests[1]).toMatchObject({ event: { weekId: event.weekId } });
    const b = rig(); selectWeeklyEvent(b.s, event, b.s.level); b.facade.startMatch(); await tick();
    clearMatchVariant(b.s); b.s.mode = 'bot';
    await rematch(b);
    expect(b.s.record?.ticket ?? null).toBeNull();
    expect(b.requests[1]).not.toHaveProperty('event');
  });

  it('second review 1: a fetched ticket that declares another ball or another quest period is not used, and the next one is asked for with the new claim', async () => {
    const ballB = { ...DECLARED, loadout: { ...DECLARED.loadout, ball: 'beach' } };
    const nextDay = { ...DECLARED, questPeriod: { daily: '2026-11-25', weekly: DECLARED.questPeriod.weekly } };
    for (const changed of [ballB, nextDay]) {
      const r = rig();
      r.facade.startMatch(); await tick();
      r.setDeclared(changed);
      await rematch(r);
      expect(r.s.matchIdentity).toBe(2); expect(r.s.record?.ticket ?? null).toBeNull();
      expect(r.requests[1]).toMatchObject({ declared: changed });
      await tick();
      await rematch(r);
      expect(r.s.record?.ticket?.id).toBe('t1');   // the ticket fetched with the new claim plays
    }
  });

  it('second review 2: a ticket fetched for one account is never used after sign-out or by another account', async () => {
    for (const next of [null, 'acc-b']) {
      const r = rig();
      r.facade.startMatch(); await tick();
      r.setAccount(next); await rematch(r);
      expect(r.s.record?.ticket ?? null, String(next)).toBeNull();
      r.setAccount('acc-a'); await rematch(r);
      expect(r.s.record?.ticket ?? null, String(next)).toBeNull();   // the spare was dropped at the change, not kept for a return
    }
  });

  /** A rig whose tickets are numbered k1, k2, ... in the order they were asked for. */
  const numbered = (over: Parameters<typeof rig>[0] = {}) => {
    let n = 0;
    const r: ReturnType<typeof rig> = rig({ ...over, issue: async () => ({ ok: true as const, status: 201, body: ticketFor(r.app, { id: `k${++n}`, mode: r.s.mode as 'bot', rules: { ...ticketFor(r.app).rules, mode: r.s.mode as 'bot' } }) }) });
    return r;
  };
  const ids = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.map(([id]) => id);

  it('#2706: marks the ticket a match plays on as started, and releases a spare that no longer fits', async () => {
    const r = numbered();
    r.facade.startMatch(); await tick();                       // no ticket at hand: the start asks for k1
    await rematch(r); await tick();                                  // k1 plays, k2 is the spare
    expect(r.s.record?.ticket?.id).toBe('k1');
    expect(ids(r.marks.start)).toEqual(['k1']);
    r.s.level = r.s.level === 1 ? 2 : 1; r.s.streaks[r.s.level] = { cur: 0, best: 0 };
    await rematch(r); await tick();                                  // k2 does not fit the new level: given back, never started
    expect(r.s.record?.ticket ?? null).toBeNull();
    expect(ids(r.marks.release)).toEqual(['k2']);
    expect(ids(r.marks.start)).toEqual(['k1']);
    await rematch(r); await tick();                                  // k3, asked for the new level, plays
    expect(r.s.record?.ticket?.id).toBe('k3');
    expect(ids(r.marks.start)).toEqual(['k1', 'k3']);
    expect(ids(r.marks.release)).toEqual(['k2']);
  });

  it('#2706: a start plays only on the seed its start mark answered, never on one the ticket carries', async () => {
    const r = numbered();
    r.marks.start.mockResolvedValue({ ok: true, status: 200, body: { seed: 777 } });
    r.facade.startMatch(); await tick();                     // no ticket at hand: the start asks for k1 (its fake carries 424242)
    const answer = r.tickets.start(r.s, r.seatOf, () => false);
    expect(answer.kind, 'a start with a spare waits for its mark').toBe('wait');
    if (answer.kind !== 'wait') return;
    await answer.until;
    expect(answer.resume().ticket).toMatchObject({ id: 'k1', seed: 777 });
    expect(ids(r.marks.start)).toEqual(['k1']);
  });

  it('#2706: without a seed no match starts on the ticket: a refused mark gives it back and refuses a seated start, a lost one is retried and keeps it (#2773)', async () => {
    const pump = async () => { for (let i = 0; i < 6; i++) await tick(); };
    const closed = numbered(); closed.setProfile('p0');
    closed.marks.start.mockResolvedValue(failure(409, 'ticket-closed'));
    closed.facade.startMatch(); await pump();
    expect(ids(closed.marks.start), 'a final refusal is not retried').toEqual(['k1']);
    expect(closed.s.record?.ticket ?? null).toBeNull();
    expect(closed.startRefused).toHaveBeenCalledWith('ticket-closed');
    expect(ids(closed.marks.release)).toEqual(['k1']);
    // No answer: the mark goes again after MARK_RETRY_MS, and the wait ends at MARK_WAIT_MS without a seed.
    const lost = numbered(); lost.setProfile('p0');
    lost.marks.start.mockResolvedValue(failure(0, 'network'));
    lost.facade.startMatch(); await pump();
    expect(ids(lost.marks.start)).toEqual(['k1']);
    lost.timers.fire(); await pump();
    expect(ids(lost.marks.start), 'one retry per wait').toEqual(['k1', 'k1']);
    lost.timers.fire(); await pump();
    expect(lost.s.record?.ticket ?? null, 'never on the unseeded ticket').toBeNull();
    expect(lost.s.match.phase, 'the practice match opened').not.toBe('menu');
    expect(ids(lost.marks.release), 'the server may have marked it').toEqual([]);
  });

  it('#2706: a spare too old or of a bracket view left waiting is released; one of another account is not', async () => {
    const stale = numbered();
    stale.facade.startMatch(); await tick();
    stale.advance(SPARE_MAX_AGE_MS); await rematch(stale); await tick();
    expect(ids(stale.marks.release)).toEqual(['k1']);
    // The concrete case of #2706: the bracket view primed T1, the start came after SPARE_MAX_AGE_MS and asked for T2.
    const tour = numbered({ mode: 'tournament', live: true }); tour.setProfile('p0'); tour.s.tour.bracketId = 'br-1';
    tour.tickets.primeTournament(tour.s, tour.seatOf); await tick();
    tour.advance(SPARE_MAX_AGE_MS);
    tour.facade.newGame(); await tick(); await tick();
    expect(ids(tour.marks.release)).toEqual(['k1']);
    expect(tour.s.record?.ticket?.id).toBe('k2');
    expect(ids(tour.marks.start)).toEqual(['k2']);
    // The ticket of another account: this session cannot release it, so it is left as before.
    const other = numbered();
    other.facade.startMatch(); await tick();
    other.setAccount('acc-b'); await rematch(other); await tick();
    expect(ids(other.marks.release)).toEqual([]);
  });

  it('second review 3: a fetched ticket is used until SPARE_MAX_AGE_MS, not after', async () => {
    const fresh = rig(), stale = rig();
    for (const r of [fresh, stale]) { r.facade.startMatch(); await tick(); }
    fresh.advance(SPARE_MAX_AGE_MS - 1); stale.advance(SPARE_MAX_AGE_MS);
    await rematch(fresh); await rematch(stale);
    expect(fresh.s.record?.ticket?.id).toBe('t1');
    expect(stale.s.record?.ticket ?? null).toBeNull();
    expect(SPARE_MAX_AGE_MS).toBe(5 * 60_000);
  });

  it('a refused or mismatching ticket is not kept', async () => {
    for (const body of [(app: ReturnType<typeof createAppState>) => ticketFor(app, { side: 1 }), (app: ReturnType<typeof createAppState>) => ticketFor(app, { initialFrame: 5 + app.session.match.frame })]) {
      const r = rig({ issue: async () => ({ ok: true, status: 201, body: body(r.app) }) });
      r.facade.startMatch(); await tick();
      await rematch(r);
      expect(r.s.matchIdentity).toBe(2); expect(r.s.record?.ticket ?? null).toBeNull();
    }
  });

  it('review 4: leaving or changing the match while a ticket is on its way never drops a start', async () => {
    const r = rig();
    r.facade.startMatch(); r.facade.toMainMenu();
    expect(r.s.matchIdentity).toBe(1);
    r.facade.startMatch();
    expect(r.s.matchIdentity).toBe(2);
    await tick();
    r.facade.startMatch(); await tick(); r.facade.startMatch(); await tick();   // a start on the spare waits for its seed (#2706)
    expect(r.s.matchIdentity).toBeGreaterThanOrEqual(3);
  });

  it('bots starts, and 2p and tournament starts with guests only, ask for nothing and stay synchronous', () => {
    for (const mode of ['bots', '2p', 'tournament'] as const) {
      const r = rig({ mode });
      if (mode === 'tournament') r.facade.newGame(); else r.facade.startMatch();
      expect(r.s.matchIdentity, mode).toBe(1); expect(r.requests, mode).toHaveLength(0); expect(r.s.record?.ticket ?? null, mode).toBeNull();
      if (mode !== 'bots') { r.facade.showTournament(); r.s.match.phase = 'over'; r.facade.startOrRestart(); expect(r.requests, mode).toHaveLength(0); }
    }
  });

  it('the attract match takes no ticket', () => {
    const r = rig({ mode: 'bot' });
    G.startAttract(r.app, r.deps);
    expect(r.requests).toHaveLength(0); expect(r.s.record?.ticket ?? null).toBeNull();
  });

  it('leaving the match uploads nothing; the open log is dropped', async () => {
    const r = rig();
    r.facade.startMatch(); await tick(); await rematch(r);
    expect(r.s.record?.ticket ?? null).not.toBeNull();
    r.facade.toMainMenu();
    expect(r.s.record?.ticket ?? null).toBeNull();
    await tick();
    expect(r.ended).not.toHaveBeenCalled(); expect(r.submits).toHaveLength(0);
  });

  it('game over hands the log and checksum to ticketEnded once and clears it', async () => {
    const r = rig();
    r.facade.startMatch(); await tick(); await rematch(r);
    const frames = r.s.record!.ticket!.frames;
    for (let i = 0; i < 3; i++) G.tickGame(r.app, { rng: seededRng(1), controls: () => [idle, idle], updateDecor: noop, sinks: sinksOf(r) });
    expect(frames).toHaveLength(3);   // one frame pair per tick that ran the sim
    r.s.match.score = [0, 0]; r.s.match.phase = 'play';
    G.gameOver(r.app, 1, r.s.match.stats, r.deps);
    G.gameOver(r.app, 1, r.s.match.stats, r.deps);
    expect(r.ended).toHaveBeenCalledTimes(1);
    expect(r.ended).toHaveBeenCalledWith({ id: 't1', frames, checksum: expect.any(Number) });
    expect(r.s.record?.ticket ?? null).toBeNull();
  });
});

/** What a side without a reward card expects. */
const NOTHING = { gold: 0, xp: 0 };
const reward = (gold: number, xp: number) => ({ gold, xp }) as GameAwardView;
const idleFrames = [[idle, idle]] as unknown as G.MatchTicketEnd['frames'];
const start = (r: ReturnType<typeof rig>) => { if (r.s.mode === 'tournament') r.facade.newGame(); else r.facade.startMatch(); };

describe('local 2p and tournament match tickets (#1346 slice 3)', () => {
  it('2p with a guest on side 0 and a profile on side 1 asks for profiles [null, p1] and the side-1 claim, never profileId', async () => {
    const r = rig({ mode: '2p' }); r.setProfile('p1', 1);
    const other = { ...DECLARED, loadout: { ...DECLARED.loadout, ball: 'beach' } };
    r.setDeclared(other, 1);
    start(r);
    expect(r.requests).toHaveLength(1);
    expect(r.requests[0]).toMatchObject({ mode: '2p', profiles: [null, 'p1'], declared: DECLARED, declared1: other, rules: { mode: '2p' } });
    expect(r.requests[0]).not.toHaveProperty('profileId');
    await tick(); await rematch(r);
    expect(r.s.record?.ticket?.id).toBe('t1');   // the rematch plays on it
    expect(r.requests).toHaveLength(2);   // 2p prefetches the next ticket for the rematch, as bot does
  });

  it('2p with two profiles asks for both; one profile on side 0 sends no declared1', () => {
    const two = rig({ mode: '2p' }); two.setProfile('p0', 0); two.setProfile('p1', 1);
    start(two);
    expect(two.requests[0]).toMatchObject({ profiles: ['p0', 'p1'], declared1: DECLARED });
    const one = rig({ mode: '2p' }); one.setProfile('p0', 0);
    start(one);
    expect(one.requests[0]).toMatchObject({ profiles: ['p0', null] });
    expect(one.requests[0]).not.toHaveProperty('declared1');
  });

  it('a bot start keeps its body: profileId, no profiles', () => {
    const r = rig(); r.setProfile('p0');
    r.facade.startMatch();
    expect(r.requests[0]).toMatchObject({ mode: 'bot', profileId: 'p0' });
    expect(r.requests[0]).not.toHaveProperty('profiles');
  });

  it('a tournament take does not prefetch the next ticket', async () => {
    const r = rig({ mode: 'tournament' }); r.setProfile('p0', 0);
    r.facade.showTournament(); await tick();   // opens the bracket and primes
    expect(r.requests).toHaveLength(1);
    r.facade.newGame(); await tick();   // the start waits for its seed (#2706)
    expect(r.s.record?.ticket?.id).toBe('t1');
    expect(r.s.tour.cur!.m.ticketId).toBe('t1');
    await tick();
    expect(r.requests).toHaveLength(1);   // no ticket for the next match: it has other players
  });

  it('prime fetches now, then the start takes the primed ticket without waiting; a second prime does not fetch again', async () => {
    const r = rig({ mode: 'tournament' }); r.setProfile('p1', 1);
    r.facade.showTournament();
    expect(r.brackets).toEqual([{ format: 'single', players: 2 }]);   // the bracket first, the ticket once it is there
    expect(r.requests).toHaveLength(0);
    await tick();
    expect(r.requests[0]).toMatchObject({ mode: 'tournament', profiles: [null, 'p1'], bracketId: 'br-1' });
    r.facade.showTournament();
    expect(r.requests).toHaveLength(1);   // a fetch ran (or runs)
    expect(r.brackets).toHaveLength(1);   // and the bracket is not asked for again
    await tick();
    r.facade.showTournament();
    expect(r.requests).toHaveLength(1);   // a fitting spare waits
    r.facade.newGame(); await tick();   // the start waits for its seed (#2706)
    expect(r.s.record?.ticket?.id).toBe('t1');
  });

  it('a started tournament match without a primed ticket stays synchronous and does not prefetch', async () => {
    const r = rig({ mode: 'tournament' }); r.setProfile('p0', 0);
    r.facade.newGame();
    expect(r.s.matchIdentity).toBe(1); expect(r.s.record?.ticket ?? null).toBeNull(); expect(r.s.tour.cur!.m.ticketId).toBeUndefined();
    await tick();
    expect(r.requests).toHaveLength(0);
  });

  it('a prime for a guests-only match, or with no client, asks for nothing', () => {
    const r = rig({ mode: 'tournament', usable: false }); r.setProfile('p0', 0);
    r.facade.showTournament();
    expect(r.requests).toHaveLength(0);
  });

  it('a spare does not fit when the side-1 profile or the side-1 claim differs, or the mode does', async () => {
    for (const change of [
      (r: ReturnType<typeof rig>) => { r.setProfile('other', 1); },
      (r: ReturnType<typeof rig>) => { r.setDeclared({ ...DECLARED, questPeriod: { daily: '2026-11-25', weekly: DECLARED.questPeriod.weekly } }, 1); },
      (r: ReturnType<typeof rig>) => { r.setProfile('p0', 0); },
    ]) {
      const r = rig({ mode: '2p' }); r.setProfile('p1', 1);
      start(r); await tick();
      change(r); await rematch(r);
      expect(r.s.record?.ticket ?? null).toBeNull();
      expect(r.requests).toHaveLength(2);
    }
    // the same two sides fit
    const same = rig({ mode: '2p' }); same.setProfile('p1', 1); start(same); await tick(); await rematch(same);
    expect(same.s.record?.ticket?.id).toBe('t1');
  });

  it('a ticket issued for another mode than the request is not used', async () => {
    const r = rig({ mode: '2p', issue: async () => ({ ok: true, status: 201, body: ticketFor(r.app, { mode: 'bot', rules: { ...ticketFor(r.app).rules, mode: 'bot' } }) }) });
    r.setProfile('p1', 1); start(r); await tick(); await rematch(r);
    expect(r.s.record?.ticket ?? null).toBeNull();
    expect(r.logs.some(l => l.includes('differs from the match'))).toBe(true);
  });

  it('game over of a 2p or tournament match on a ticket hands the log to ticketEnded', async () => {
    for (const mode of ['2p', 'tournament'] as const) {
      const r = rig({ mode }); r.setProfile('p0', 0); r.setProfile('p1', 1);
      if (mode === 'tournament') { r.facade.showTournament(); await tick(); await tick(); r.facade.newGame(); await tick(); } else { start(r); await tick(); await rematch(r); }
      expect(r.s.record?.ticket?.id, mode).toBe('t1');
      r.s.match.score = [0, 0]; r.s.match.phase = 'play';
      G.gameOver(r.app, 1, r.s.match.stats, r.deps);
      expect(r.ended, mode).toHaveBeenCalledWith({ id: 't1', frames: expect.any(Array), checksum: expect.any(Number) });
    }
  });

  it('bots matches never take a ticket log', async () => {
    const r = rig({ mode: 'bots' });
    G.gameOver(r.app, 1, r.s.match.stats, { ...r.deps });
    r.s.record = LocalRecord.start(r.s.inputSeen, seededRng(1), 'x');
    G.gameOver(r.app, 1, r.s.match.stats, r.deps);
    expect(r.ended).not.toHaveBeenCalled();
  });
});

describe('local ticket upload failure goes to the result queue (#1346 slice 3)', () => {
  it('#2053: a failed local upload retains both live estimates through reload and refreshes both after one retry', async () => {
    const data = new Map<string, string>();
    const kv: KeyValueStore = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
    let down = true, uploads = 0;
    const reads: string[] = [];
    const submit = async (): Promise<Reply<MatchVerdict>> => {
      uploads++;
      return down ? { ok: false, status: 503, error: 'busy', reason: null, retryAfterMs: null }
        : { ok: true, status: 200, body: { status: 'accepted', result: { ticketId: 't1', mode: '2p', version: CANONICAL_VERSION,
          winner: 0, ticks: 1, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [0, 0], playSeconds: 1, checksum: 7 } } };
    };
    const boot = () => createServerEconomy({
      kv, api: { usable: () => true, send: async (_route, opts) => {
        reads.push(opts!.params!.profileId!);
        return { kind: 'ok', status: 200, body: { live: true, gold: down ? 0 : 100, xp: 0, owned: [], revision: down ? 0 : 1 } };
      } },
      client: { submit, status: vi.fn() }, session: () => ({ accountId: 'acc-a', csrfToken: 'csrf' }),
      online: () => true, newRequestId: () => 'req', now: () => 0, schedule: noop, changed: noop, notBooked: noop,
    });
    const first = boot();
    await first.economy.refresh('p0'); await first.economy.refresh('p1');
    const r = rig({ mode: '2p', submit }); r.setProfile('p0', 0); r.setProfile('p1', 1);
    r.unsent.mockImplementation((e: UnsentLocal) => first.queue.enqueue(e));
    start(r); await tick(); await rematch(r);
    matchAwards(r.s).views = [reward(30, 0), reward(10, 0)];
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 });
    await tick(); await first.queue.drain();
    const reloaded = boot();
    const waiting = [reloaded.queue.pending('p0'), reloaded.queue.pending('p1')];
    const entries = readResultQueue(kv).entries;
    expect.soft(waiting).toEqual([30, 10]);
    expect(entries).toHaveLength(1);
    expect(entries.filter(e => e.submission.body.length > 0)).toHaveLength(1);
    reads.length = 0; uploads = 0; down = false;
    await reloaded.queue.drain(); await tick(); await reloaded.queue.drain();
    console.info('AC-1/AC-4 measurement', JSON.stringify({ waiting, ticketSlots: entries.length, storedLogs: entries.filter(e => e.submission.body.length > 0).length, retryUploads: uploads, refreshedProfiles: reads }));
    expect(reads).toEqual(['p0', 'p1']);
    expect(uploads).toBe(1);
    expect(reloaded.economy.shown('p0')).toMatchObject({ gold: 100, pending: 0 });
    expect(reloaded.economy.shown('p1')).toMatchObject({ gold: 100, pending: 0 });
  });
  /** A 2p match with two profiles, ticket t1 taken; returns the rig after its log was handed to `ended`. */
  async function finished(submit: () => Promise<Reply<never>>) {
    const r = rig({ mode: '2p', submit }); r.setProfile('p0', 0); r.setProfile('p1', 1);
    start(r); await tick(); await rematch(r);
    r.setAccount('acc-b');   // the account that fetched the ticket owns the result, not the one signed in at the end
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 });
    await tick();
    return r;
  }
  it('a give-up before the first tick (a log of 0 frames) uploads nothing and hands nothing over (#2410)', async () => {
    const r = rig({ mode: '2p' }); r.setProfile('p0', 0); r.setProfile('p1', 1);
    start(r); await tick(); await rematch(r);
    r.tickets.ended({ id: 't1', frames: [], checksum: 7, giveUp: { seat: null } });
    await tick();
    expect(r.submits).toHaveLength(0);
    expect(r.unsent).not.toHaveBeenCalled();
  });
  // Which replies are transient is tested at the classifier (match-upload.test.ts); this is the wiring of one.
  it('a transient failure hands over one ticket with its profile sides and the account of the take', async () => {
    const r = await finished(async () => ({ ok: false, status: 503, error: 'busy', reason: null, retryAfterMs: null }));
    expect(r.unsent).toHaveBeenCalledTimes(1);
    expect(r.unsent).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'acc-a', ticketId: 't1', participants: [{ profileId: 'p0', estimate: NOTHING }, { profileId: 'p1', estimate: NOTHING }], expiresAt: 1, submission: expect.objectContaining({ length: 1, checksum: 7 }) }));
  });
  it('#2716: each side keeps its own reward of the match, also when the next match settled before the upload failed', async () => {
    let fail = (): void => {};
    const submit = () => new Promise<Reply<MatchVerdict>>(resolve => { fail = () => { resolve({ ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null }); }; });
    const r = rig({ mode: '2p', submit }); r.setProfile('p0', 0); r.setProfile('p1', 1);
    start(r); await tick(); await rematch(r);
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 });
    matchAwards(r.s).views = [reward(20, 100), reward(9, 76)];   // the game settles right after its log went out
    await rematch(r);
    matchAwards(r.s).views = [reward(1, 2), reward(3, 4)];
    expect(r.unsent).not.toHaveBeenCalled();
    fail(); await tick();
    expect(r.unsent.mock.calls.map(([e]) => (e as UnsentLocal).participants)).toEqual([[{ profileId: 'p0', estimate: { gold: 20, xp: 100 } }, { profileId: 'p1', estimate: { gold: 9, xp: 76 } }]]);
  });
  it('only the sides with a profile are handed over', async () => {
    const r = rig({ mode: '2p' }); r.setProfile('p1', 1);
    start(r); await tick(); await rematch(r);
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
    expect(r.unsent).toHaveBeenCalledWith(expect.objectContaining({ participants: [{ profileId: 'p1', estimate: NOTHING }] }));
  });
  it('a 4xx refusal is logged and never handed over; another account hears nothing of it (#2788)', async () => {
    const r = await finished(async () => ({ ok: false, status: 422, error: 'ticket-void', reason: null, retryAfterMs: null }));
    expect(r.unsent).not.toHaveBeenCalled();
    expect(r.logs.some(l => l.includes('log upload failed'))).toBe(true);
    expect(r.refused).not.toHaveBeenCalled();   // `finished` signs another account in before the log goes out
  });
  it('an accepted upload hands nothing over', async () => {
    const r = await finished(async () => ({ ok: true, status: 200, body: { status: 'accepted', result: { winner: 0, ticks: 1 } } }) as never);
    expect(r.unsent).not.toHaveBeenCalled();
  });
  it('#1548: an accepted upload tells each profile side it settled, once; a failure, a refusal or another account tells none', async () => {
    const accepted = async () => ({ ok: true, status: 200, body: { status: 'accepted', result: { winner: 0, ticks: 1 } } }) as never;
    const r = rig({ mode: '2p', submit: accepted }); r.setProfile('p0', 0); r.setProfile('p1', 1);
    start(r); await tick(); await rematch(r);
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
    expect(r.settled.mock.calls).toEqual([['p0'], ['p1']]);
    const guestSide = rig({ mode: '2p', submit: accepted }); guestSide.setProfile('p1', 1);
    start(guestSide); await tick(); await rematch(guestSide);
    guestSide.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
    expect(guestSide.settled.mock.calls, 'a guest side is never read').toEqual([['p1']]);
    expect((await finished(accepted)).settled, 'the account changed meanwhile').not.toHaveBeenCalled();
    for (const submit of [
      async () => ({ ok: true, status: 200, body: { status: 'rejected', reason: 'checksum' } }) as never,
      async () => ({ ok: true, status: 200, body: { status: 'pending' } }) as never,
      async () => ({ ok: false, status: 422, error: 'ticket-void', reason: null, retryAfterMs: null }) as never,
      async () => ({ ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null }) as never,
    ]) {
      const f = rig({ mode: '2p', submit }); f.setProfile('p0', 0);
      start(f); await tick(); await rematch(f);
      f.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
      expect(f.settled).not.toHaveBeenCalled();
    }
  });
  it('a bot match fails over to unsent for its one profile', async () => {
    const r = rig({ mode: 'bot' }); r.setProfile('p0');
    r.facade.startMatch(); await tick(); await rematch(r);
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
    expect(r.unsent).toHaveBeenCalledWith(expect.objectContaining({ participants: [{ profileId: 'p0', estimate: NOTHING }] }));
  });
});

describe('offline start (#1346 D6)', () => {
  it('a start without a ticket after an offline failure calls offlineStart; a successful issue clears the flag', async () => {
    let online = false;
    const r = rig({ issue: async () => online ? { ok: true as const, status: 201, body: ticketFor(r.app) } : failure(0, 'network') });
    r.facade.startMatch();
    expect(r.offlineStart).not.toHaveBeenCalled();   // nothing failed yet
    await tick();
    await rematch(r);   // the backoff runs: no ticket, and the last attempt failed for being offline
    expect(r.s.record?.ticket ?? null).toBeNull();
    expect(r.offlineStart).toHaveBeenCalledTimes(1);
    online = true; r.advance(TICKETS_OFF_MS);
    await rematch(r);   // asks again, no spare yet, still flagged
    expect(r.offlineStart).toHaveBeenCalledTimes(2);
    await tick();
    await rematch(r);
    expect(r.s.record?.ticket?.id).toBe('t1');
    expect(r.offlineStart).toHaveBeenCalledTimes(2);   // a ticket start says nothing
  });
  // Which failures count as offline is tested at the issuer (ticket-issuer.test.ts); this is the wiring of a refusal.
  it('a refusal does not count as offline', async () => {
    const r = rig({ issue: async () => failure(429, 'too-many-tickets') });
    r.facade.startMatch(); await tick(); await rematch(r);
    expect(r.offlineStart).not.toHaveBeenCalled();
  });
  it.each(['version-mismatch', 'career-locked', 'event-unavailable', 'invalid-ticket'])(
    'blocks a bot start on a final %s refusal, shows the notice and asks again (#2210, #2440)', async error => {
      const r = rig({ live: true, issue: async () => failure(error === 'version-mismatch' ? 409 : 400, error) });
      r.setProfile('p0');
      r.facade.startMatch(); await tick();
      expect(r.requests, 'a refused start does not prefetch another ticket').toHaveLength(1);
      expect(r.startRefused).toHaveBeenLastCalledWith(error);
      expect(r.s.matchIdentity).toBe(0);
      expect(r.offlineStart).not.toHaveBeenCalled();
      const before = r.requests.length;
      await rematch(r); await tick();
      expect(r.requests.length).toBeGreaterThan(before);
      expect(r.startRefused).toHaveBeenLastCalledWith(error);
      expect(r.s.matchIdentity).toBe(0);
      expect(r.offlineStart).not.toHaveBeenCalled();
    });

  it('carries a final bracket refusal even when no ticket can be requested (#2210)', async () => {
    const r = rig({ mode: 'tournament', live: true, bracket: async () => failure(409, 'version-mismatch') });
    r.setProfile('p0');
    r.tickets.primeTournament(r.s, r.seatOf); await tick();
    r.facade.startMatch(); await tick();
    expect(r.offlineStart).toHaveBeenLastCalledWith('version-mismatch');
  });

  it('clears a final refusal after a successful ticket (#2210)', async () => {
    let refused = true;
    const r = rig({ live: true, issue: async () => refused ? failure(409, 'version-mismatch') : { ok: true, status: 201, body: ticketFor(r.app) } });
    r.setProfile('p0'); r.facade.startMatch(); await tick();
    expect(r.startRefused).toHaveBeenLastCalledWith('version-mismatch');
    refused = false; await rematch(r); await tick();
    expect(r.s.record?.ticket?.id).toBe('t1');
    expect(r.startRefused).toHaveBeenCalledTimes(1);
  });
  it('applies to 2p starts with a profile, and not to a guests-only start', async () => {
    const r = rig({ mode: '2p', issue: async () => failure(0, 'network') }); r.setProfile('p1', 1);
    start(r); await tick(); await rematch(r);
    expect(r.offlineStart).toHaveBeenCalledTimes(1);
  });
});

describe('tournament registration (#1346 AC-7)', () => {
  const reg = { profileId: 'p0', bracketId: 'br-1', matches: [{ ticketId: 't1', winnerSide: 0 as const }] };
  const conflict = async () => ({ ok: false as const, status: 409, error: 'unsettled', reason: null, retryAfterMs: null });
  it('retries on 409 after 30 s, 2 min and 10 min, then stops on booked', async () => {
    let n = 0;
    const r = rig({ register: async () => n++ < 2 ? await conflict() : { ok: true as const, status: 200, body: { status: 'booked' as const } } });
    const done = r.tickets.register(reg);
    await tick(); expect(r.registrations).toHaveLength(1);
    r.timers.fire(); await tick(); expect(r.registrations).toHaveLength(2);
    r.timers.fire(); await done;
    expect(r.registrations).toHaveLength(3);
    expect(r.registrations[0]).toEqual({ profileId: 'p0', bracketId: 'br-1', matches: [{ ticketId: 't1', winnerSide: 0 }] });
    expect(REGISTER_RETRY_MS).toEqual([30_000, 120_000, 600_000]);
    expect(r.logs.some(l => l.includes('booked'))).toBe(true);
  });
  it('gives up after three retries', async () => {
    const r = rig({ register: conflict });
    const done = r.tickets.register(reg);
    for (let i = 0; i < 4; i++) { await tick(); r.timers.fire(); }
    await done;
    expect(r.registrations).toHaveLength(4);
  });
  // Which replies retry is tested at the classifier (match-upload.test.ts); this is the wiring of a final and a transient one.
  it('a refusal is final; a transient failure retries', async () => {
    const refused = rig({ register: async () => ({ ok: false as const, status: 422, error: 'refused', reason: null, retryAfterMs: null }) });
    await refused.tickets.register(reg);
    expect(refused.registrations).toHaveLength(1);
    let n = 0;
    const busy = rig({ register: async () => n++ === 0 ? { ok: false as const, status: 503, error: 'x', reason: null, retryAfterMs: null } : { ok: true as const, status: 200, body: { status: 'already' as const } } });
    const done = busy.tickets.register(reg); await tick(); busy.timers.fire(); await done;
    expect(busy.registrations).toHaveLength(2);
  });
  it('waits for the uploads in flight before it sends', async () => {
    let release: () => void = () => {};
    const r = rig({ mode: '2p', submit: () => new Promise(res => { release = () => res({ ok: false, status: 422, error: 'ticket-void', reason: null, retryAfterMs: null }); }) });
    r.setProfile('p0', 0); start(r); await tick(); await rematch(r);
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 1 });
    const done = r.tickets.register(reg);
    await tick(); await tick();
    expect(r.registrations).toHaveLength(0);
    release(); await done;
    expect(r.registrations).toHaveLength(1);
  });
  it('without a client it does nothing', async () => {
    const none = createLocalTickets({ client: null, now: () => 0, declared: () => DECLARED, account: () => null, log: { info: noop, warn: noop } });
    await expect(none.register(reg)).resolves.toBeUndefined();
  });
});

describe('the server bracket of a tournament run (#1497)', () => {
  it('a tournament start without a bracket asks for nothing, and a bot start needs none', async () => {
    const r = rig({ mode: 'tournament' }); r.setProfile('p0');
    r.facade.newGame(); await tick();
    expect(r.requests).toHaveLength(0);
    expect(r.s.record?.ticket ?? null).toBeNull();
    const bot = rig(); bot.facade.startMatch(); await tick();
    expect(bot.requests).toHaveLength(1);
  });

  it('the ticket body of a tournament start carries the bracket, and a 2p body does not', async () => {
    const r = rig({ mode: 'tournament' }); r.setProfile('p0'); r.s.tour.bracketId = 'br-9';
    r.tickets.primeTournament(r.s, r.seatOf); await tick();
    expect(r.requests[0]).toMatchObject({ mode: 'tournament', bracketId: 'br-9', profiles: ['p0', null] });
    r.facade.newGame(); await tick();   // the start waits for its seed (#2706)
    expect(r.s.record?.ticket?.id).toBe('t1');
    const two = rig({ mode: '2p' }); two.setProfile('p0'); two.s.tour.bracketId = 'br-9';
    two.facade.startMatch(); await tick();
    expect(two.requests).toHaveLength(1);
    expect(two.requests[0]).not.toHaveProperty('bracketId');
  });

  it('a spare ticket of one bracket does not fit a start of another', async () => {
    const r = rig({ mode: 'tournament' }); r.setProfile('p0'); r.s.tour.bracketId = 'br-1';
    r.tickets.primeTournament(r.s, r.seatOf); await tick();
    r.s.tour.bracketId = 'br-2'; r.facade.newGame();
    expect(r.s.record?.ticket ?? null).toBeNull();
    r.s.tour.bracketId = 'br-1';
    r.tickets.primeTournament(r.s, r.seatOf); await tick();
    r.facade.newGame(); await tick();   // the start waits for its seed (#2706)
    expect(r.s.record?.ticket?.id).toBe('t1');
  });

  it('primeTournament stores the bracket id and asks for the run format and size; an unavailable client asks for nothing', async () => {
    const r = rig({ mode: 'tournament' }); r.setProfile('p0'); r.s.tour.format = 'double';
    r.tickets.primeTournament(r.s, r.seatOf); await tick();
    expect(r.s.tour.bracketId).toBe('br-1');
    expect(r.brackets).toEqual([{ format: 'double', players: 2 }]);
    const guest = rig({ mode: 'tournament', usable: false });
    guest.tickets.primeTournament(guest.s, guest.seatOf); await tick();
    expect(guest.s.tour.bracketId).toBeUndefined();
    expect(guest.brackets).toHaveLength(0);
    const none = createLocalTickets({ client: null, now: () => 0, declared: () => DECLARED, account: () => null, log: { info: noop, warn: noop } });
    const without = rig({ mode: 'tournament' });
    none.primeTournament(without.s, without.seatOf); await tick();
    expect(without.s.tour.bracketId).toBeUndefined();
    expect(without.brackets).toHaveLength(0);
  });

  it('a final bracket refusal leaves requests enabled; a timeout backs off like a ticket', async () => {
    // Each failure kind is tested at the issuer; these requests prove the local bracket wiring.
    const r = rig({ mode: 'tournament', bracket: async () => failure(400, 'invalid-bracket') }); r.setProfile('p0');
    r.tickets.primeTournament(r.s, r.seatOf); await tick();
    expect(r.s.tour.bracketId).toBeUndefined();
    expect(r.logs.some(l => l.includes('bracket: invalid-bracket'))).toBe(true);
    r.tickets.primeTournament(r.s, r.seatOf); await tick();
    expect(r.brackets).toHaveLength(2);
    const slow = rig({ mode: 'tournament', bracket: () => new Promise(() => {}) }); slow.setProfile('p0');
    slow.tickets.primeTournament(slow.s, slow.seatOf);
    slow.timers.fire(); await tick();
    expect(slow.s.tour.bracketId).toBeUndefined();
    expect(slow.tickets.start(slow.s, slow.seatOf, () => true)).toEqual({ kind: 'now', ticket: null, unpaid: true });
    slow.tickets.primeTournament(slow.s, slow.seatOf); await tick();
    expect(slow.brackets).toHaveLength(1);
    slow.advance(TICKETS_OFF_MS);
    slow.tickets.primeTournament(slow.s, slow.seatOf);
    expect(slow.brackets).toHaveLength(2);
  });

  it('the facade opens one bracket per run, stores its id on the run and primes the first ticket with it', async () => {
    const r = rig({ mode: 'tournament' }); r.setProfile('p0', 0);
    expect(r.s.tour.bracketId).toBeUndefined();
    r.facade.showTournament(); r.facade.showTournament();
    await tick();
    expect(r.brackets).toHaveLength(1);
    expect(r.s.tour.bracketId).toBe('br-1');
    expect(r.requests).toHaveLength(1);
    expect(r.requests[0]).toMatchObject({ mode: 'tournament', bracketId: 'br-1' });
    r.facade.newGame(); await tick();   // the start waits for its seed (#2706)
    expect(r.s.record?.ticket?.id).toBe('t1');
  });

  it('a bracket that arrives after a new run started is not kept, and the new run asks for its own', async () => {
    const answers: ((r: Reply<TournamentBracket>) => void)[] = [];
    const r = rig({ mode: 'tournament', bracket: req => new Promise(res => { answers.push(r => res(r)); void req; }) });
    r.setProfile('p0', 0);
    r.facade.showTournament();
    startRun(r.s.tour, r.rng); nextMatch(r.s.tour);   // the rematch: a new bracket, a new run
    expect(r.s.tour.bracketId).toBeUndefined();
    answers[0]!({ ok: true, status: 201, body: { bracketId: 'old', format: 'single', players: 2 } });
    await tick();
    expect(r.s.tour.bracketId).toBeUndefined();
    expect(r.requests).toHaveLength(0);
    r.facade.showTournament();
    answers[1]!({ ok: true, status: 201, body: { bracketId: 'new', format: 'single', players: 2 } });
    await tick();
    expect(r.s.tour.bracketId).toBe('new');
    expect(r.requests[0]).toMatchObject({ bracketId: 'new' });
  });

  it('a run starts without a bracket when the server refuses: its matches take no ticket and the run plays on', async () => {
    const r = rig({ mode: 'tournament', bracket: async () => ({ ok: false, status: 404, error: null, reason: null, retryAfterMs: null }) }); r.setProfile('p0', 0);
    r.facade.showTournament(); await tick();
    expect(r.s.tour.bracketId).toBeUndefined();
    r.facade.newGame();
    expect(r.s.matchIdentity).toBe(1); expect(r.s.record?.ticket ?? null).toBeNull();
    expect(r.requests).toHaveLength(0);
  });

  it('buildBracket clears the bracket of the run before', () => {
    const r = rig({ mode: 'tournament' });
    r.s.tour.bracketId = 'old';
    startRun(r.s.tour, r.rng);
    expect(r.s.tour.bracketId).toBeUndefined();
  });
});

describe('a live start waits for its ticket (#1540)', () => {
  it.each([0, 408, 500, 502, 503])('#2440 outage %s permits ordinary bot practice without rewards in shadow and live economy', async status => {
    for (const live of [false, true]) {
      const r = rig({ live, issue: async () => failure(status, status === 0 ? 'network' : 'unavailable') });
      r.setProfile('p0');
      r.facade.startMatch(); await tick();
      expect(r.s.matchIdentity, `ordinary bot practice remains available (live: ${live})`).toBe(1);
      expect(r.s.record?.ticket ?? null).toBeNull();
      expect(r.startRefused).not.toHaveBeenCalled();
      expect(r.offlineStart).toHaveBeenCalledWith(status === 0 ? undefined : 'unavailable');
      expect(r.tickets.start(r.s, r.seatOf, () => live)).toEqual({ kind: 'now', ticket: null, unpaid: true, ...(status === 0 ? {} : { refusal: 'unavailable' }) });
      await rematch(r); await tick();
      expect(r.s.matchIdentity).toBe(2);
      expect(r.requests, 'practice during the outage backoff sends no request').toHaveLength(1);
      r.advance(600_000); await rematch(r); await tick();
      expect(r.requests, 'the existing ten-minute request backoff remains').toHaveLength(2);
    }
  });

  it('#2440 outage404 keeps verifier-disabled shadow bot rewards unchanged', async () => {
    const r = rig({ issue: async () => failure(404, 'not-found') });
    r.setProfile('p0'); r.facade.startMatch(); await tick();
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.record?.ticket ?? null).toBeNull();
    expect(r.offlineStart).not.toHaveBeenCalled();
    expect(r.startRefused).not.toHaveBeenCalled();
    expect(r.tickets.start(r.s, r.seatOf, () => false)).toEqual({ kind: 'now', ticket: null, unpaid: false });
    await rematch(r); await tick();
    expect(r.s.matchIdentity).toBe(2);
    expect(r.requests).toHaveLength(1);
  });

  it.each([408, 500, 502, 503])('#2440 outage %s still blocks career progress', async status => {
    const r = rig({ issue: async () => failure(status, 'unavailable') });
    r.setProfile('p0'); selectCareer(r.s, CAREER_OPPONENTS[0]!.id);
    r.facade.startMatch(); await tick();
    expect(r.s.matchIdentity).toBe(0);
    expect(r.startRefused).toHaveBeenCalledWith('unavailable', 600_000);
    expect(r.offlineStart).not.toHaveBeenCalled();
    r.facade.startMatch(); await tick();
    expect(r.s.matchIdentity).toBe(0);
    expect(r.requests).toHaveLength(1);
  });

  it('#2440 blocks a signed-in career start after a network failure instead of playing unpaid practice', async () => {
    const r = rig({ issue: async () => failure(0, 'network') });
    r.setProfile('p0'); selectCareer(r.s, CAREER_OPPONENTS[0]!.id);
    r.facade.startMatch();
    expect(r.facade.starting()).toBe(true);
    await tick();
    expect(r.s.matchIdentity).toBe(0);
    expect(r.startRefused).toHaveBeenCalledWith('network', 600_000);
    expect(r.offlineStart).not.toHaveBeenCalled();
    expect(r.facade.starting()).toBe(false);
    r.facade.startMatch(); await tick();
    expect(r.s.matchIdentity).toBe(0);
    expect(r.requests, 'the outage backoff applies to career retries too').toHaveLength(1);
  });

  it.each(['shadow-bot', 'live-bot', 'career'])('#2440 refuses a throttled signed-in %s start and retries after the server delay', async mode => {
    const career = mode === 'career';
    let refused = true;
    const r = rig({ live: mode === 'live-bot', issue: async req => refused
      ? { ok: false, status: 429, error: 'rate-limited', reason: null, retryAfterMs: 12_000 }
      : { ok: true, status: 201, body: ticketFor(r.app, { career: req.career, rules: { ...req.rules, level: req.level ?? r.s.level } }) } });
    r.setProfile('p0');
    if (career) selectCareer(r.s, CAREER_OPPONENTS[0]!.id);
    r.facade.startMatch(); await tick();
    expect(r.s.matchIdentity, 'a refused match must never play an unverified result').toBe(0);
    expect(r.startRefused).toHaveBeenCalledWith('rate-limited', 12_000);
    expect(r.offlineStart).not.toHaveBeenCalled();
    expect(r.facade.starting()).toBe(false);
    r.facade.startMatch(); await tick();
    expect(r.s.matchIdentity).toBe(0);
    expect(r.requests).toHaveLength(1);
    refused = false; r.advance(12_000);
    r.facade.startMatch(); await tick();
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.record?.ticket?.id).toBe('t1');
  });

  it('a signed-in career start waits for a fitting ticket in shadow economy (#2401)', async () => {
    const r = rig({ issue: async req => {
      return { ok: true, status: 201, body: ticketFor(r.app, { career: req.career, rules: { ...req.rules, level: req.level ?? r.s.level } }) };
    } }); r.setProfile('p0'); selectCareer(r.s, CAREER_OPPONENTS[0]!.id);
    r.facade.startMatch();
    expect(r.s.matchIdentity, 'career progress needs a server-verifiable match before economy cutover too').toBe(0);
    expect(r.waits).toEqual([true]);
    await tick();
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.record?.ticket?.id).toBe('t1');
    expect(r.requests[0]).toHaveProperty('career', 'sunny');
    expect(r.waits).toEqual([true, false]);
  });

  /** A ticket answer the test hands out by hand. */
  function deferred() {
    const answers: ((reply: Reply<MatchTicket>) => void)[] = [];
    return { answers, issue: () => new Promise<Reply<MatchTicket>>(res => { answers.push(res); }) };
  }

  it('the first bot start after loading waits for the ticket it asks for and plays on it; the rematch ticket is asked next', async () => {
    const r = rig({ live: true }); r.setProfile('p0'); r.s.match.frame = 777;
    r.facade.startMatch();
    expect(r.s.matchIdentity, 'nothing starts before the answer').toBe(0);
    expect(r.waits).toEqual([true]);
    expect(r.requests).toHaveLength(1);
    await tick();
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.record?.ticket ?? null).toEqual({ id: 't1', frames: [] });
    expect(r.s.match.frame).toBe(777);
    expect(r.waits).toEqual([true, false]);
    expect(r.announced).toEqual([false]);
    expect(r.offlineStart).not.toHaveBeenCalled();
    expect(r.requests, 'one ticket for this match, one for the rematch').toHaveLength(2);
  });

  it('a second start during the wait starts nothing more; Escape to the menu cancels the wait and no match starts', async () => {
    const d = deferred(), r = rig({ live: true, issue: d.issue }); r.setProfile('p0');
    r.facade.startMatch(); r.facade.startMatch(); r.facade.newGame();
    expect(r.requests).toHaveLength(1);
    d.answers[0]!({ ok: true, status: 201, body: ticketFor(r.app) }); await tick();
    expect(r.s.matchIdentity).toBe(1);
    expect(r.waits).toEqual([true, false]);

    const d2 = deferred(), c = rig({ live: true, issue: d2.issue }); c.setProfile('p0');
    c.facade.startMatch();
    c.facade.toMainMenu();
    expect(c.waits).toEqual([true, false]);
    d2.answers[0]!({ ok: true, status: 201, body: ticketFor(c.app) }); await tick();
    c.timers.fire(); await tick();
    expect(c.s.matchIdentity, 'the cancelled start stays cancelled').toBe(0);
    expect(c.s.match.phase).toBe('menu');
  });

  it('Cancel preserves the starting screen and releases a late ticket instead of saving it for another start (#2314)', async () => {
    const d = deferred(), r = rig({ live: true, issue: d.issue }); r.setProfile('p0');
    const phase = r.s.match.phase;
    r.facade.startMatch();
    r.facade.cancelStart();
    expect(r.facade.starting()).toBe(false);
    expect(r.s.match.phase).toBe(phase);
    d.answers[0]!({ ok: true, status: 201, body: ticketFor(r.app, { id: 'cancelled-ticket' }) }); await tick();
    expect(r.s.matchIdentity).toBe(0);
    r.facade.startMatch();
    expect(r.s.matchIdentity, 'the cancelled ticket cannot start the next match either').toBe(0);
    expect(r.facade.starting()).toBe(true);
    expect(r.requests).toHaveLength(2);
    r.facade.cancelStart();
  });

  it('a bots start while the rematch ticket is on its way does not wait', async () => {
    const d = deferred(), r = rig({ live: true, issue: d.issue }); r.setProfile('p0');
    r.facade.startMatch();
    d.answers[0]!({ ok: true, status: 201, body: ticketFor(r.app) }); await tick();
    expect(r.s.matchIdentity).toBe(1);
    expect(d.answers, 'the rematch ticket is on its way').toHaveLength(2);
    expect(r.requests).toHaveLength(2);
    r.s.mode = 'bots'; r.s.match.phase = 'over';
    r.facade.startOrRestart();
    expect(r.s.matchIdentity).toBe(2);
    expect(r.waits).toEqual([true, false]);
  });

  it('a live 2p start with two signed-in profiles waits for its ticket and plays on it', async () => {
    const r = rig({ live: true, mode: '2p' }); r.setProfile('p0', 0); r.setProfile('p1', 1);
    r.facade.startMatch();
    expect(r.s.matchIdentity).toBe(0);
    expect(r.requests[0]).toMatchObject({ mode: '2p', profiles: ['p0', 'p1'] });
    await tick();
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.record?.ticket?.id).toBe('t1');
    expect(r.waits).toEqual([true, false]);
  });

  it('a wait whose promise rejects takes the layer down and starts without a ticket', async () => {
    const r = rig({ live: true, start: () => ({ kind: 'wait', until: Promise.reject(new Error('lost')), resume: () => ({ kind: 'now', ticket: null, unpaid: true }) }) }); r.setProfile('p0');
    r.facade.startMatch();
    expect(r.waits).toEqual([true]);
    await tick();
    expect(r.waits).toEqual([true, false]);
    expect(r.facade.starting()).toBe(false);
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.record?.ticket ?? null).toBeNull();
    expect(r.offlineStart).toHaveBeenCalledTimes(1);
  });

  it('pause, resume, the tournament plan, leaving the tournament and cancelStart each cancel the wait', async () => {
    const cases: [string, 'bot' | 'tournament', (r: ReturnType<typeof rig>) => void][] = [
      ['pauseGame', 'bot', r => r.facade.pauseGame()],
      ['resumeGame', 'bot', r => r.facade.resumeGame()],
      ['showTournament', 'tournament', r => r.facade.showTournament()],
      ['leaveTournament', 'tournament', r => r.facade.leaveTournament()],
      ['cancelStart (browser back, #1540 relay 2)', 'bot', r => r.facade.cancelStart()],
    ];
    for (const [name, mode, cancel] of cases) {
      const d = deferred(), r = rig({ live: true, mode, issue: d.issue }); r.setProfile('p0', 0);
      if (mode === 'tournament') { r.facade.showTournament(); await tick(); r.facade.newGame(); } else r.facade.startMatch();
      expect(r.facade.starting(), name).toBe(true);
      const identity = r.s.matchIdentity;
      cancel(r);
      expect(r.facade.starting(), name).toBe(false);
      expect(r.waits, name).toEqual([true, false]);
      for (const answer of d.answers) answer({ ok: true, status: 201, body: ticketFor(r.app) });
      await tick(); r.timers.fire(); await tick();
      expect(r.s.matchIdentity, `${name}: no match starts after the cancel`).toBe(identity);
    }
  });

  it('an online match that opens during the wait is not replaced by the waiting bot start', async () => {
    const d = deferred(), r = rig({ live: true, issue: d.issue }); r.setProfile('p0');
    r.facade.startMatch();
    r.s.mode = 'online'; r.s.match.phase = 'play';   // the online handshake found an opponent (game/online-match.ts)
    d.answers[0]!({ ok: true, status: 201, body: ticketFor(r.app) }); await tick();
    expect(r.s.matchIdentity).toBe(0);
    expect(r.s.mode).toBe('online');
    expect(r.waits).toEqual([true, false]);
  });
});


describe('#3118 a run match the server does not take as the next one', () => {
  it.each([3, null])('starts nothing and says where the run goes on (%s)', from => {
    const r = rig({ start: () => ({ kind: 'now', ticket: null, unpaid: false, blocked: true, refusal: 'run-order', runFrom: from }) }), before = r.s.matchIdentity;
    start(r);
    expect(r.runRefused.mock.calls).toEqual([[from]]);
    expect(r.startRefused).not.toHaveBeenCalled();
    expect(r.s.matchIdentity).toBe(before);
  });
});

describe('#3118 a run match without a connection', () => {
  it('starts nothing, says so once, and starts on the next press with a ticket', () => {
    let waits = true;
    const r = rig({ start: () => waits ? { kind: 'now', ticket: null, unpaid: false, blocked: true, refusal: 'network', retryInMs: 600_000, runWaits: true } : { kind: 'now', ticket: null, unpaid: false } }), before = r.s.matchIdentity;
    start(r);
    expect([r.runWaits.mock.calls.length, r.startRefused.mock.calls.length, r.offlineStart.mock.calls.length, r.s.matchIdentity]).toEqual([1, 0, 0, before]);
    waits = false; start(r);
    expect(r.s.matchIdentity).not.toBe(before);
  });
});

describe('career ticket confirmations', () => {
  const first = CAREER_OPPONENTS[0]!.id;
  async function career(submit: () => Promise<Reply<MatchVerdict>>) {
    const r = rig({ submit, issue: async req => {
      const q = req;
      return { ok: true, status: 201, body: ticketFor(r.app, { career: q.career, rules: { ...q.rules, mode: 'bot', level: q.level ?? r.s.level, ...(q.personality ? { personality: [q.personality[0], q.personality[1]] } : {}) } }) };
    } }); r.setProfile('original'); selectCareer(r.s, first);
    start(r); await tick(); await rematch(r); await tick();
    // The session has already moved to another profile and opponent when this upload completes.
    r.setProfile('other'); selectCareer(r.s, CAREER_OPPONENTS[1]!.id);
    return r;
  }
  const accepted = (winner: 0 | 1 = 0, ending?: 'afk') => ({ ok: true, status: 200, body: { status: 'accepted', result: { winner, ticks: 1, ...(ending ? { ending } : {}) } } }) as Reply<MatchVerdict>;
  it('uses the original profile and opponent once, even after the session changed', async () => {
    const r = await career(async () => accepted());
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
    expect(r.careerWon.mock.calls).toEqual([['original', first]]);
  });
  it.each([accepted(1), accepted(0, 'afk'), { ok: true, status: 200, body: { status: 'rejected', reason: 'checksum' } } as Reply<MatchVerdict>])('does not confirm a loss, early ending or rejection (%j)', async reply => {
    const r = await career(async () => reply);
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
    expect(r.careerWon).not.toHaveBeenCalled();
  });
  it('fences a different signed-in account', async () => {
    const r = await career(async () => accepted()); r.setAccount('other-account');
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
    expect(r.careerWon).not.toHaveBeenCalled();
  });
  it.each([{ ok: true, status: 202, body: { status: 'pending' } } as Reply<MatchVerdict>, failure(409, 'ticket-used')])('queues stored career logs for status polling (%j)', async reply => {
    const r = await career(async () => reply);
    r.tickets.ended({ id: 't1', frames: idleFrames, checksum: 7 }); await tick();
    expect(r.careerWon).not.toHaveBeenCalled();
    expect(r.unsent).toHaveBeenCalledWith(expect.objectContaining({ state: 'pending', career: { profileId: 'original', opponentId: first } }));
  });
});
