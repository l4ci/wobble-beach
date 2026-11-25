import { describe, expect, it, vi } from 'vitest';
import type { MatchTicket } from '@wobble/shared/protocol';
import { createFxState } from '../../../src/fx/state';
import * as G from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { createSessionFacade } from '../../../src/app/session-facade';
import { createLocalTickets, LOCAL_TICKET_DEADLINE_MS, SPARE_MAX_AGE_MS } from '../../../src/app/local-tickets';
import { ruleInputs } from '../../../src/game/match-rules';
import { TICKETS_OFF_MS, type Reply, type SeatTimers, type TicketClient } from '../../../src/app/online/match-ticket';
import { seededRng } from '../../../src/sim/rng';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';

const noop = () => {};
const DECLARED = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-24', weekly: '2026-11-23' } };
const ticketFor = (app: ReturnType<typeof createAppState>, over: Partial<MatchTicket> = {}): MatchTicket => {
  const s = app.session;
  return { id: 't1', side: 0, mode: 'bot', seed: 424242, initialFrame: s.match.frame, version: CANONICAL_VERSION, expiresAt: 1, declared: DECLARED,
    rules: { mode: 'bot', turbo: s.turbo, setsMode: s.setsMode, level: s.level, custom: { ...s.custom } }, ...over };
};

/** Timers the test runs by hand. */
function manualTimers(): SeatTimers & { fire(): void } {
  let next = 0;
  const due = new Map<number, () => void>();
  return { set(fn) { due.set(++next, fn); return next; }, clear(h) { due.delete(h as number); }, fire() { const fns = [...due.values()]; due.clear(); for (const fn of fns) fn(); } };
}

function rig(opts: { usable?: boolean; issue?: (req: unknown) => Promise<Reply<MatchTicket>>; mode?: 'bot' | 'bots' | '2p' | 'tournament'; withTickets?: boolean; declared?: () => typeof DECLARED } = {}) {
  const rng = seededRng(5), app = createAppState({ createFxState, rng }), s = app.session;
  s.mode = opts.mode ?? 'bot'; s.streaks[s.level] = { cur: 0, best: 0 };
  s.devs = ['wasd', 'arrows'];
  let now = 1000, declared: typeof DECLARED = DECLARED, account: string | null = 'acc-a';
  const requests: Record<string, unknown>[] = [];
  const submits: unknown[] = [];
  const client: TicketClient = {
    usable: () => opts.usable ?? true,
    issue: req => { requests.push(req as unknown as Record<string, unknown>); return (opts.issue ?? (async () => ({ ok: true as const, status: 201, body: ticketFor(app) })))(req); },
    join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), status: vi.fn(),
    submit: async (...a) => { submits.push(a); return { ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null }; },
  };
  const timers = manualTimers(), logs: string[] = [];
  const tickets = createLocalTickets({ client, now: () => now, declared: opts.declared ?? (() => declared), account: () => account, log: { info: l => logs.push(l), warn: l => logs.push(l) }, timers });
  const ended = vi.fn();
  let profile: { id: string } | null = null;
  const deps: G.SessionDeps = {
    rng, profileOf: () => profile as ReturnType<G.SessionDeps['profileOf']>, burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, saveStreak: noop,
    openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop, ticketEnded: ended,
  };
  const announced: boolean[] = [];
  const facade = createSessionFacade({
    app, deps: () => deps, navigation: () => ({ changed: r => { announced.push(!!r); } }), game: G, rerollAfterQuit: noop, afterMainMenu: noop,
    ...(opts.withTickets === false ? {} : { tickets }),
  });
  return { app, s, rng, deps, facade, tickets, requests, submits, timers, logs, ended, announced, advance: (ms: number) => { now += ms; }, setProfile: (id: string | null) => { profile = id === null ? null : { id }; },
    setDeclared: (d: typeof DECLARED) => { declared = d; }, setAccount: (a: string | null) => { account = a; } };
}
const tick = () => new Promise<void>(r => setTimeout(r, 0));

const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
function sinksOf(r: ReturnType<typeof rig>): G.TickDeps['sinks'] {
  return { hud: r.s.hud, faces: r.s.faces, mode: () => r.s.mode, rand: () => 0, blobColor: (i: 0 | 1) => r.s.match.blobs[i].color, nameOf: (i: 0 | 1) => r.s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop, buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: (w: 0 | 1) => G.gameOver(r.app, w, r.s.match.stats, r.deps), onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop } as unknown as G.TickDeps['sinks'];
}
/** Ends the running match and asks for the rematch, as the game-over screen does. */
function rematch(r: ReturnType<typeof rig>): void { r.s.match.phase = 'over'; r.facade.startOrRestart(); }
const failure = (status: number, error: string | null): Reply<MatchTicket> => ({ ok: false, status, error, reason: null, retryAfterMs: null });

describe('local bot match tickets (#1346 slice 1)', () => {
  it('a guest or a start without a ticket client stays synchronous and draws the seed exactly as before', () => {
    const plain = rig({ withTickets: false }), guest = rig({ usable: false });
    plain.facade.startMatch(); guest.facade.startMatch();
    expect(plain.s.matchIdentity).toBe(1); expect(guest.s.matchIdentity).toBe(1);
    expect(guest.requests).toHaveLength(0);
    expect(guest.s.localRng!.state()).toBe(plain.s.localRng!.state());
    expect(guest.rng.next()).toBe(plain.rng.next());
    expect(guest.s.ticketLog).toBeNull();
    const none = createLocalTickets({ client: null, now: () => 0, declared: () => DECLARED, account: () => null, log: { info: noop, warn: noop } });
    expect(none.wanted('bot')).toBe(false);
  });

  it('review 3 (AC-6): a signed-in bot start with a hanging ticket request starts at once and shows its first frame without delay', () => {
    const plain = rig({ withTickets: false }), r = rig({ issue: () => new Promise(() => {}) });
    r.facade.startMatch(); plain.facade.startMatch();
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.match.phase).toBe(plain.s.match.phase);
    expect(r.s.ticketLog).toBeNull();
    // the seed is drawn exactly as without tickets
    expect(r.s.localRng!.state()).toBe(plain.s.localRng!.state());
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
      rematch(r);
      expect(r.s.matchIdentity).toBe(2);
      await tick();
      r.s.match.phase = 'over'; r.facade.startOrRestart();
      expect(r.s.matchIdentity).toBe(3);
      expect(r.s.ticketLog).toBeNull();
    }
  });

  it('review 3: every failed or slow ticket request sets the backoff, and no start waits for it', async () => {
    const slow = rig({ issue: () => new Promise(() => {}) });
    slow.facade.startMatch(); slow.timers.fire(); await tick();
    expect(slow.tickets.wanted('bot')).toBe(false);
    expect(slow.logs.some(l => l.includes('no answer in time'))).toBe(true);
    expect(LOCAL_TICKET_DEADLINE_MS).toBe(1500);
    for (const [status, error] of [[500, 'internal'], [429, 'too-many-tickets'], [400, 'unknown-profile'], [404, 'not-found'], [0, 'network']] as const) {
      const r = rig({ issue: async () => failure(status, error) });
      r.facade.startMatch(); expect(r.s.matchIdentity).toBe(1);
      await tick();
      expect(r.tickets.wanted('bot'), `${status}`).toBe(false);
      rematch(r);
      expect(r.s.matchIdentity).toBe(2);
      expect(r.requests, `${status}`).toHaveLength(1);
      r.advance(TICKETS_OFF_MS); expect(r.tickets.wanted('bot')).toBe(true);
    }
  });

  it('the next start plays on the ticket fetched during the previous one: its seed and frame', async () => {
    const r = rig(); r.s.match.frame = 777;
    r.facade.startMatch();
    expect(r.s.matchIdentity).toBe(1); expect(r.s.ticketLog).toBeNull();
    expect(r.requests).toEqual([expect.objectContaining({ version: CANONICAL_VERSION, mode: 'bot', level: r.s.level, initialFrame: 777, declared: DECLARED, rules: { mode: 'bot', turbo: r.s.turbo, setsMode: r.s.setsMode, custom: r.s.custom } })]);
    await tick();
    r.s.match.frame = 900;
    rematch(r);
    expect(r.s.matchIdentity).toBe(2);
    expect(r.s.match.frame).toBe(777);
    expect(r.s.ticketLog).toEqual({ id: 't1', frames: [] });
    expect(r.requests).toHaveLength(2);   // the following start's ticket is on its way
  });

  it('a fetched ticket for other rules, another level or another profile is not used', async () => {
    for (const change of [
      (r: ReturnType<typeof rig>) => { r.s.turbo = !r.s.turbo; },
      (r: ReturnType<typeof rig>) => { r.s.level = r.s.level === 1 ? 2 : 1; r.s.streaks[r.s.level] = { cur: 0, best: 0 }; },
      (r: ReturnType<typeof rig>) => { r.setProfile('other'); },
    ]) {
      const r = rig();
      r.facade.startMatch(); await tick();
      change(r);
      rematch(r);
      expect(r.s.matchIdentity).toBe(2); expect(r.s.ticketLog).toBeNull();
      expect(r.requests[1]).toMatchObject({ rules: { turbo: ruleInputs(r.s).turbo } });
    }
  });

  it('second review 1: a fetched ticket that declares another ball or another quest period is not used, and the next one is asked for with the new claim', async () => {
    const ballB = { ...DECLARED, loadout: { ...DECLARED.loadout, ball: 'beach' } };
    const nextDay = { ...DECLARED, questPeriod: { daily: '2026-11-25', weekly: DECLARED.questPeriod.weekly } };
    for (const changed of [ballB, nextDay]) {
      const r = rig();
      r.facade.startMatch(); await tick();
      r.setDeclared(changed);
      rematch(r);
      expect(r.s.matchIdentity).toBe(2); expect(r.s.ticketLog).toBeNull();
      expect(r.requests[1]).toMatchObject({ declared: changed });
      await tick();
      rematch(r);
      expect(r.s.ticketLog?.id).toBe('t1');   // the ticket fetched with the new claim plays
    }
  });

  it('second review 2: a ticket fetched for one account is never used after sign-out or by another account', async () => {
    for (const next of [null, 'acc-b']) {
      const r = rig();
      r.facade.startMatch(); await tick();
      r.setAccount(next); rematch(r);
      expect(r.s.ticketLog, String(next)).toBeNull();
      r.setAccount('acc-a'); rematch(r);
      expect(r.s.ticketLog, String(next)).toBeNull();   // the spare was dropped at the change, not kept for a return
    }
  });

  it('second review 3: a fetched ticket is used until SPARE_MAX_AGE_MS, not after', async () => {
    const fresh = rig(), stale = rig();
    for (const r of [fresh, stale]) { r.facade.startMatch(); await tick(); }
    fresh.advance(SPARE_MAX_AGE_MS - 1); stale.advance(SPARE_MAX_AGE_MS);
    rematch(fresh); rematch(stale);
    expect(fresh.s.ticketLog?.id).toBe('t1');
    expect(stale.s.ticketLog).toBeNull();
    expect(SPARE_MAX_AGE_MS).toBe(5 * 60_000);
  });

  it('a refused or mismatching ticket is not kept', async () => {
    for (const body of [(app: ReturnType<typeof createAppState>) => ticketFor(app, { side: 1 }), (app: ReturnType<typeof createAppState>) => ticketFor(app, { initialFrame: 5 + app.session.match.frame })]) {
      const r = rig({ issue: async () => ({ ok: true, status: 201, body: body(r.app) }) });
      r.facade.startMatch(); await tick();
      rematch(r);
      expect(r.s.matchIdentity).toBe(2); expect(r.s.ticketLog).toBeNull();
    }
  });

  it('review 4: leaving or changing the match while a ticket is on its way never drops a start', async () => {
    const r = rig();
    r.facade.startMatch(); r.facade.toMainMenu();
    expect(r.s.matchIdentity).toBe(1);
    r.facade.startMatch();
    expect(r.s.matchIdentity).toBe(2);
    await tick();
    r.facade.startMatch(); r.facade.startMatch();
    expect(r.s.matchIdentity).toBeGreaterThanOrEqual(3);
  });

  it('bots, 2p and tournament starts ask for nothing and stay synchronous', () => {
    for (const mode of ['bots', '2p', 'tournament'] as const) {
      const r = rig({ mode });
      expect(r.tickets.wanted(mode)).toBe(false);
      if (mode === 'tournament') continue;   // starts through `newGame`, which takes no ticket in this slice
      r.facade.startMatch();
      expect(r.s.matchIdentity).toBe(1); expect(r.requests).toHaveLength(0); expect(r.s.ticketLog).toBeNull();
    }
  });

  it('the attract match takes no ticket', () => {
    const r = rig({ mode: 'bot' });
    G.startAttract(r.app, r.deps);
    expect(r.requests).toHaveLength(0); expect(r.s.ticketLog).toBeNull();
  });

  it('leaving the match uploads nothing; the open log is dropped', async () => {
    const r = rig();
    r.facade.startMatch(); await tick(); rematch(r);
    expect(r.s.ticketLog).not.toBeNull();
    r.facade.toMainMenu();
    expect(r.s.ticketLog).toBeNull();
    await r.tickets.flush();
    expect(r.ended).not.toHaveBeenCalled(); expect(r.submits).toHaveLength(0);
  });

  it('game over hands the log and checksum to ticketEnded once and clears it', async () => {
    const r = rig();
    r.facade.startMatch(); await tick(); rematch(r);
    const frames = r.s.ticketLog!.frames;
    for (let i = 0; i < 3; i++) G.tickGame(r.app, { rng: seededRng(1), controls: () => [idle, idle], updateDecor: noop, sinks: sinksOf(r) });
    expect(frames).toHaveLength(3);   // one frame pair per tick that ran the sim
    r.s.match.score = [0, 0]; r.s.match.phase = 'play';
    G.gameOver(r.app, 1, r.s.match.stats, r.deps);
    G.gameOver(r.app, 1, r.s.match.stats, r.deps);
    expect(r.ended).toHaveBeenCalledTimes(1);
    expect(r.ended).toHaveBeenCalledWith({ id: 't1', frames, checksum: expect.any(Number) });
    expect(r.s.ticketLog).toBeNull();
  });
});
