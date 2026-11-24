import { describe, expect, it, vi } from 'vitest';
import type { MatchTicket } from '@wobble/shared/protocol';
import { createFxState } from '../../../src/fx/state';
import * as G from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { createSessionFacade } from '../../../src/app/session-facade';
import { createLocalTickets, LOCAL_TICKET_DEADLINE_MS } from '../../../src/app/local-tickets';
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

function rig(opts: { usable?: boolean; issue?: (req: unknown) => Promise<Reply<MatchTicket>>; mode?: 'bot' | 'bots' | '2p' | 'tournament'; withTickets?: boolean } = {}) {
  const rng = seededRng(5), app = createAppState({ createFxState, rng }), s = app.session;
  s.mode = opts.mode ?? 'bot'; s.streaks[s.level] = { cur: 0, best: 0 };
  s.devs = ['wasd', 'arrows'];
  let now = 1000;
  const requests: Record<string, unknown>[] = [];
  const submits: unknown[] = [];
  const client: TicketClient = {
    usable: () => opts.usable ?? true,
    issue: req => { requests.push(req as unknown as Record<string, unknown>); return (opts.issue ?? (async () => ({ ok: true as const, status: 201, body: ticketFor(app) })))(req); },
    join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), status: vi.fn(),
    submit: async (...a) => { submits.push(a); return { ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null }; },
  };
  const timers = manualTimers(), logs: string[] = [];
  const tickets = createLocalTickets({ client, now: () => now, declared: () => DECLARED, log: { info: l => logs.push(l), warn: l => logs.push(l) }, timers });
  const ended = vi.fn();
  const deps: G.SessionDeps = {
    rng, profileOf: () => null, burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, saveStreak: noop,
    openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop, ticketEnded: ended,
  };
  const announced: boolean[] = [];
  const facade = createSessionFacade({
    app, deps: () => deps, navigation: () => ({ changed: r => { announced.push(!!r); } }), game: G, rerollAfterQuit: noop, afterMainMenu: noop,
    ...(opts.withTickets === false ? {} : { tickets }),
  });
  return { app, s, rng, deps, facade, tickets, requests, submits, timers, logs, ended, announced, advance: (ms: number) => { now += ms; } };
}
const tick = () => new Promise<void>(r => setTimeout(r, 0));

describe('local bot match tickets (#1346 slice 1)', () => {
  it('a guest or a start without a ticket client stays synchronous and draws the seed exactly as before', () => {
    const plain = rig({ withTickets: false }), guest = rig({ usable: false });
    plain.facade.startMatch(); guest.facade.startMatch();
    expect(plain.s.matchIdentity).toBe(1); expect(guest.s.matchIdentity).toBe(1);
    expect(guest.requests).toHaveLength(0);
    expect(guest.s.localRng!.state()).toBe(plain.s.localRng!.state());
    expect(guest.rng.next()).toBe(plain.rng.next());
    expect(guest.s.ticketLog).toBeNull();
    const none = createLocalTickets({ client: null, now: () => 0, declared: () => DECLARED, log: { info: noop, warn: noop } });
    expect(none.wanted('bot')).toBe(false);
  });

  it('a signed-in bot start asks for a ticket with the match rules and plays on its seed and frame', async () => {
    const r = rig(); r.s.match.frame = 777;
    r.facade.startMatch();
    expect(r.s.matchIdentity).toBe(0);   // the start waits for the ticket
    await tick();
    expect(r.requests).toEqual([expect.objectContaining({ version: CANONICAL_VERSION, mode: 'bot', level: r.s.level, initialFrame: 777, declared: DECLARED, rules: { mode: 'bot', turbo: r.s.turbo, setsMode: r.s.setsMode, custom: r.s.custom } })]);
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.match.frame).toBe(777);
    expect(r.s.ticketLog).toEqual({ id: 't1', frames: [] });
    expect(r.announced).toEqual([false]);
  });

  it('a second start while the ticket is on its way issues nothing more', async () => {
    const r = rig();
    r.facade.startMatch(); r.facade.startMatch(); r.facade.startOrRestart();
    await tick();
    expect(r.requests).toHaveLength(1);
    expect(r.s.matchIdentity).toBe(1);
  });

  it('a rematch after game over takes a new ticket', async () => {
    const r = rig();
    r.s.match.phase = 'over';
    r.facade.startOrRestart();
    expect(r.s.matchIdentity).toBe(0);
    await tick();
    expect(r.requests).toHaveLength(1); expect(r.s.matchIdentity).toBe(1); expect(r.s.ticketLog?.id).toBe('t1');
  });

  it('no answer within the deadline starts the match without a ticket', async () => {
    const r = rig({ issue: () => new Promise(() => {}) });
    r.facade.startMatch();
    await tick();
    expect(r.s.matchIdentity).toBe(0);
    r.timers.fire(); await tick();
    expect(r.s.matchIdentity).toBe(1);
    expect(r.s.ticketLog).toBeNull();
    expect(r.logs.some(l => l.includes('no answer in time'))).toBe(true);
    expect(LOCAL_TICKET_DEADLINE_MS).toBe(1500);
  });

  it('a 404 switches tickets off for TICKETS_OFF_MS and the match starts as before', async () => {
    const r = rig({ issue: async () => ({ ok: false, status: 404, error: 'not-found', reason: null, retryAfterMs: null }) });
    r.facade.startMatch(); await tick();
    expect(r.s.matchIdentity).toBe(1); expect(r.s.ticketLog).toBeNull();
    expect(r.tickets.wanted('bot')).toBe(false);
    r.s.match.phase = 'over';
    r.facade.startOrRestart();
    expect(r.s.matchIdentity).toBe(2);   // synchronous again: no second request
    expect(r.requests).toHaveLength(1);
    r.advance(TICKETS_OFF_MS); expect(r.tickets.wanted('bot')).toBe(true);
  });

  it('a refused or mismatching ticket runs the match without one', async () => {
    for (const body of [(app: ReturnType<typeof createAppState>) => ticketFor(app, { side: 1 }), (app: ReturnType<typeof createAppState>) => ticketFor(app, { initialFrame: 5 + app.session.match.frame })]) {
      const r = rig({ issue: async () => ({ ok: true, status: 201, body: body(r.app) }) });
      r.facade.startMatch(); await tick();
      expect(r.s.matchIdentity).toBe(1); expect(r.s.ticketLog).toBeNull();
    }
    const refused = rig({ issue: async () => ({ ok: false, status: 400, error: 'unknown-profile', reason: null, retryAfterMs: null }) });
    refused.facade.startMatch(); await tick();
    expect(refused.s.matchIdentity).toBe(1); expect(refused.s.ticketLog).toBeNull();
    expect(refused.tickets.wanted('bot')).toBe(true);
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
    r.facade.startMatch(); await tick();
    expect(r.s.ticketLog).not.toBeNull();
    r.facade.toMainMenu();
    expect(r.s.ticketLog).toBeNull();
    await r.tickets.flush();
    expect(r.ended).not.toHaveBeenCalled(); expect(r.submits).toHaveLength(0);
  });

  it('leaving to the menu while the ticket is on its way drops that start', async () => {
    const r = rig();
    r.facade.startMatch(); r.facade.toMainMenu(); await tick();
    expect(r.s.matchIdentity).toBe(0); expect(r.s.ticketLog).toBeNull();
  });

  it('game over hands the log and checksum to ticketEnded once and clears it', async () => {
    const r = rig();
    r.facade.startMatch(); await tick();
    const frames = r.s.ticketLog!.frames;
    const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
    const sinks = { hud: r.s.hud, faces: r.s.faces, mode: () => r.s.mode, rand: () => 0, blobColor: (i: 0 | 1) => r.s.match.blobs[i].color, nameOf: (i: 0 | 1) => r.s.playerNames[i],
      hitSound: noop, wallSound: noop, netSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop, buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
      onGameOver: (w: 0 | 1) => G.gameOver(r.app, w, r.s.match.stats, r.deps), onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop } as unknown as G.TickDeps['sinks'];
    for (let i = 0; i < 3; i++) G.tickGame(r.app, { rng: seededRng(1), controls: () => [idle, idle], updateDecor: noop, sinks });
    expect(frames).toHaveLength(3);   // one frame pair per tick that ran the sim
    r.s.match.score = [0, 0]; r.s.match.phase = 'play';
    G.gameOver(r.app, 1, r.s.match.stats, r.deps);
    G.gameOver(r.app, 1, r.s.match.stats, r.deps);
    expect(r.ended).toHaveBeenCalledTimes(1);
    expect(r.ended).toHaveBeenCalledWith({ id: 't1', frames, checksum: expect.any(Number) });
    expect(r.s.ticketLog).toBeNull();
  });
});
