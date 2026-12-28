import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { PAUSE_BUDGET_MS, RECONNECT_MS, SCORELESS_ABANDON_MS } from '../../../src/config/net';
import { RANKED } from '../../../src/config/match-policy';
import { isPaused, onlineMatch, SYNC_RESEND_MS } from '../../../src/game/online-match';
import { IDLE } from '../../../src/sim/input-frame';
import { onlineSky, pickSetDaytime, type TickDeps } from '../../../src/game/session';
import { createAppState, freshOnlineMatch, type AppState } from '../../../src/game/state';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { selectPlaytest, selectTrial, trialMatch } from '../../../src/game/playtest';
import type { HandshakeResult } from '../../../src/net/handshake';
import { parseNetMsg, type Cosmetics } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import { handChannel } from '../net/fake-channel';

/** Boundary of the OnlineMatch module: channel messages and a clock go in, `view()` and events come out. */
const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const HS: HandshakeResult = { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };

function host(present = () => true, peerGone = () => false) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const channel = handChannel(), clock = { ms: 0 };
  const m = onlineMatch(app);
  m.start({ result: HS, side: 0, channel, build: 'b', now: () => clock.ms, present, peerGone });
  return { app, m, channel, clock, tickDeps: { sinks: { hud: app.session.hud } } as TickDeps };   // a match judged for its end confirms its free first ticks
}

/** The host's pause is abandoned after a point: the other side accepts the proposed forfeit. Returns what the first tick yielded. */
function forfeited() {
  const h = host(), { app, m, clock, tickDeps, channel } = h;
  app.session.match.score = [1, 0];   // a point is on the board, so the abandoned pause is a forfeit
  m.pause('menu');
  const state = channel.sent.filter(x => x.t === 'pause-state').at(-1);
  if (state?.t !== 'pause-state') throw new Error('no pause state sent');
  channel.deliver({ t: 'pause-state-ack', match: HS.seed, rev: state.rev, seq: state.accounts[1].seq, point: true });
  clock.ms = 60_000;
  const events = m.tick(tickDeps);   // the abandoned pause is proposed; the other side accepts it
  const prepare = channel.sent.find(x => x.t === 'pause-prepare');
  if (prepare?.t !== 'pause-prepare') throw new Error('no forfeit proposed');
  channel.deliver({ t: 'pause-accept', match: HS.seed, rev: prepare.rev });
  return { ...h, events };
}

type Fields = Record<string, unknown>;
/** A value no start or leave writes: a Map stays a Map; anything else is callable with `dispose`/`send`/`confirmBuffered`, so `o.runner?.dispose()` and `o.stopControl?.()` still run on it. */
function stale(key: string, fresh: unknown): unknown {
  if (typeof fresh === 'number') return -7;
  if (typeof fresh === 'boolean') return !fresh;
  if (typeof fresh === 'string') return `stale:${key}`;
  if (fresh instanceof Map) return new Map([[-7, -7]]);
  return Object.assign(() => undefined, { stale: key, dispose: () => undefined, send: () => undefined, confirmBuffered: () => undefined });
}
/** Puts a stale value into every key `freshOnlineMatch()` returns, so a field added there is covered with no edit here. */
function dirty(app: AppState): Map<string, unknown> {
  const o = app.session.online as unknown as Fields, fresh = freshOnlineMatch() as unknown as Fields, marks = new Map<string, unknown>();
  for (const k of Object.keys(fresh)) { marks.set(k, stale(k, fresh[k])); o[k] = marks.get(k); }
  return marks;
}
/** `fresh` with every function replaced by "any function": closures are new per call. */
const loose = (v: unknown): unknown => typeof v === 'function' ? expect.any(Function)
  : v === null || typeof v !== 'object' || v instanceof Map || Array.isArray(v) ? v
    : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, loose(x)]));

describe('OnlineMatch', () => {
  it('starts playing with a live link and the untouched pause figures', () => {
    const { m } = host();
    expect(m.view()).toMatchObject({ phase: 'playing', connectionAlive: true, canEndPause: false, pauseHeld: false, pauseBudgetLeft: [30, 30], pauseRemote: null });
    expect(m.view().cosmetics.map(c => c.name)).toEqual(['Hanna', 'Gus']);
  });

  it('an online start drops the give-up of the local match before it, so the online end board reads none (#2410)', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.giveUp = { giver: 0 };
    onlineMatch(app).start({ result: HS, side: 0, channel: handChannel(), build: 'b', now: () => 0, present: () => true, peerGone: () => false });
    expect(app.session.giveUp).toBeNull();
  });
  it('shows the host\'s sky while the match runs and gives the local sky back at every end', () => {
    const sky = { ...HS, daytime: 'dusk' as const, seasons: ['winter' as const] };
    const start = () => {
      const app = createAppState({ createFxState, rng: seededRng(1) });
      app.session.daytime = 'noon';
      onlineMatch(app).start({ result: sky, side: 1, channel: handChannel(), build: 'b' });
      return app;
    };
    const app = start();
    expect(app.session.daytime).toBe('dusk');
    expect(onlineSky(app.session)).toEqual({ daytime: 'dusk', seasons: ['winter'] });
    const other = start();
    for (const peer of [app, other]) {
      peer.session.match.sets = [1, 0];
      pickSetDaytime(peer);
      expect(peer.session.daytime).not.toBe('dusk');
      expect(peer.session.arena).toBe('jungle');  // 4242 % 9
      expect(peer.session.online.daytime).toBe('dusk');  // the opening sky in the log
    }
    expect(onlineSky(app.session)).toEqual(onlineSky(other.session));
    app.session.online.phase = 'ended'; app.session.online.endReason = 'over';   // a settled game over
    expect(onlineSky(app.session)).toBeNull();
    const left = start();
    onlineMatch(left).leave();
    expect(onlineSky(left.session)).toBeNull();
    expect(left.session.daytime).toBe('noon');
    const dropped = start();
    dropped.session.online.phase = 'ended'; dropped.session.online.endReason = 'disconnected';
    expect(onlineSky(dropped.session)).toBeNull();
    app.session.mode = 'bot';
    app.session.online.phase = 'playing';
    expect(onlineSky(app.session)).toBeNull();   // not the online mode: no sky of the host
  });
  it('is the same object per app, and its view is the live state', () => {
    const { app, m } = host();
    expect(onlineMatch(app)).toBe(m);
    expect(m.view()).toBe(app.session.online);
  });

  it('pauses and resumes this side; isPaused follows', () => {
    const { app, m } = host(), o = app.session.online;
    m.pause('menu');
    expect(m.view().phase).toBe('paused-local');
    expect(isPaused(o)).toBe(true);
    m.resume();
    expect(m.view().phase).toBe('playing');
    expect(isPaused(o)).toBe(false);
  });

  it('derives the pause figures from the control on every read, without a tick', () => {
    const { m, clock } = host();
    m.pause('menu');
    expect(m.view().pauseBudgetLeft).toEqual([30, 30]);
    clock.ms += 5_000;
    expect(m.view().pauseBudgetLeft).toEqual([25, 30]);
    clock.ms += PAUSE_BUDGET_MS;
    expect(m.view().pauseBudgetLeft).toEqual([0, 30]);
  });

  it('ends on the other side\'s leave, ignores a leave of another match', () => {
    const { m, channel, tickDeps } = host();
    channel.deliver({ t: 'leave', match: 1 });
    expect(m.view().phase).toBe('playing');
    channel.deliver({ t: 'leave', match: HS.seed });
    expect(m.view()).toMatchObject({ phase: 'ended', endReason: 'left' });
    expect(m.view().message).not.toBe('');
    expect(m.tick(tickDeps)).toEqual([]);
  });

  it('a crafted lapsed flag on the peer\'s leave does not pick this side\'s end message', () => {
    const { m, channel } = host();
    const msg = parseNetMsg({ t: 'leave', match: HS.seed, lapsed: true });
    expect(msg).not.toBeNull();
    channel.deliver(msg!);
    expect(m.view()).toMatchObject({ phase: 'ended', endReason: 'left' });
  });

  it('awards the remaining player once after a scored leave, even while behind', () => {
    const { app, m, channel, tickDeps } = host();
    app.session.match.score = [1, 3];
    channel.deliver({ t: 'leave', match: HS.seed });
    expect(m.view()).toMatchObject({ phase: 'ended', departureEnd: { winner: 0, sets: [0, 0], score: [1, 3] } });
    expect(m.tick(tickDeps)).toEqual([{ kind: 'departure', outcome: { kind: 'departure', id: '4242:departure', winner: 0, evidence: { sets: [0, 0], score: [1, 3], setScores: [] } } }]);
    channel.deliver({ t: 'leave', match: HS.seed });
    expect(m.tick(tickDeps)).toEqual([]);
  });

  it('holds the match over a lost link and ends it when the window is over', () => {
    const { m, clock, tickDeps } = host();
    clock.ms = 1_000;
    m.setLink(false); m.linkLost();
    expect(m.view()).toMatchObject({ phase: 'reconnecting', connectionAlive: false });
    expect(m.reconnectDeadline()).toBe(1_000 + RECONNECT_MS);
    clock.ms = 1_000 + RECONNECT_MS - 1;
    expect(m.tick(tickDeps)).toEqual([]);
    expect(m.view().phase).toBe('reconnecting');
    clock.ms = 1_000 + RECONNECT_MS;
    expect(m.tick(tickDeps)).toEqual([]);   // no result: nothing for the rewards seam
    expect(m.view()).toMatchObject({ phase: 'ended', endReason: 'disconnected' });
    expect(m.reconnectDeadline()).toBeNull();
  });

  it('awards a scored reconnect timeout only after signaling reported the opponent left', () => {
    const { app, m, clock, tickDeps } = host(() => true, () => true);
    app.session.match.score = [0, 1];
    m.linkLost(); clock.ms = RECONNECT_MS;
    expect(m.tick(tickDeps)).toMatchObject([{ kind: 'departure', outcome: { winner: 0 } }]);
    expect(m.tick(tickDeps)).toEqual([]);
  });

  it('leaves both devices uncounted when only the P2P path fails', () => {
    const a = host(), b = host();
    b.m.start({ result: HS, side: 1, channel: b.channel, build: 'b', now: () => b.clock.ms });
    for (const p of [a, b]) {
      p.app.session.match.score = [1, 3];
      p.m.linkLost(); p.clock.ms = RECONNECT_MS;
      expect(p.m.tick(p.tickDeps)).toEqual([]);
      expect(p.m.view()).toMatchObject({ phase: 'ended', endReason: 'disconnected', departureEnd: null });
      expect(p.m.tick(p.tickDeps)).toEqual([]);
    }
  });

  it('counts a lost local network as a loss when our seat did not return', () => {
    const { app, m, clock, tickDeps } = host(() => false);
    app.session.match.score = [0, 1];
    m.linkLost(); clock.ms = RECONNECT_MS;
    expect(m.tick(tickDeps)).toMatchObject([{ kind: 'departure', outcome: { winner: 1 } }]);
  });

  // #1332 (D1 on #88): a ranked departure is a loss at any score, also 0:0, once the ticket holds a mutual checkpoint.
  /** A ranked host at 0:0 whose lockstep verified through tick `verified` (29, 59, ...; -1 before the first stride). */
  function rankedHost(verified: number, present = () => true, peerGone = () => false) {
    const h = host(present, peerGone), o = h.app.session.online;
    o.conn.policy = RANKED;
    Object.defineProperty(o.runner!, 'verifiedThrough', { get: () => verified });
    return h;
  }

  it('1332 AC-3 a ranked 0:0 match counts a departure once the server can rate it: the leaver loses', () => {
    const left = rankedHost(29);
    left.channel.deliver({ t: 'leave', match: HS.seed });
    expect(left.m.view()).toMatchObject({ phase: 'ended', endReason: 'left', departureEnd: { winner: 0, sets: [0, 0], score: [0, 0] } });
    expect(left.m.tick(left.tickDeps)).toEqual([{ kind: 'departure', outcome: { kind: 'departure', id: '4242:departure', winner: 0, evidence: { sets: [0, 0], score: [0, 0], setScores: [] } } }]);
    const lost = rankedHost(119, () => false);
    lost.m.linkLost(); lost.clock.ms = RECONNECT_MS;
    expect(lost.m.tick(lost.tickDeps)).toMatchObject([{ kind: 'departure', outcome: { winner: 1 } }]);
    expect(lost.m.view()).toMatchObject({ phase: 'ended', endReason: 'disconnected', departureEnd: { winner: 1, score: [0, 0] } });
  });

  // A quit uploads the leaver's final checkpoint (tick 30): the server rates it (rating-contract "1332 a ranked 0:0 quit at tick 30").
  // The leaver's own side is profile-service "1332 a local ranked leave".
  it('1332 a ranked 0:0 quit between tick 30 and 119 counts for the staying seat, as the server rates it', () => {
    for (const verified of [29, 59, 89]) {
      const h = rankedHost(verified);
      h.channel.deliver({ t: 'leave', match: HS.seed });
      expect(h.m.tick(h.tickDeps), `verified ${verified}`).toMatchObject([{ kind: 'departure', outcome: { winner: 0, evidence: { score: [0, 0] } } }]);
    }
  });

  // A silent leaver sent no checkpoint before tick 120: the server voids it (rating-contract "1332 a silent ranked 0:0 leaver").
  it('1332 a silent ranked 0:0 departure between tick 30 and 119 counts on neither side; from tick 119 on, on both', () => {
    const departures = (verified: number) => {
      const stayer = rankedHost(verified, () => true, () => true), leaver = rankedHost(verified, () => false);
      for (const h of [stayer, leaver]) { h.m.linkLost(); h.clock.ms = RECONNECT_MS; }
      return [stayer.m.tick(stayer.tickDeps), leaver.m.tick(leaver.tickDeps)];
    };
    for (const verified of [29, 59, 89, 118]) expect(departures(verified), `verified ${verified}`).toEqual([[], []]);
    expect(departures(119)).toMatchObject([[{ kind: 'departure', outcome: { winner: 0 } }], [{ kind: 'departure', outcome: { winner: 1 } }]]);
  });

  it('1332 AC-2 a ranked 0:0 departure before the first stride is verified, and any unranked 0:0 departure, stay uncounted', () => {
    for (const h of [rankedHost(-1), host()]) {
      h.channel.deliver({ t: 'leave', match: HS.seed });
      expect(h.m.view()).toMatchObject({ phase: 'ended', endReason: 'left', departureEnd: null });
      expect(h.m.tick(h.tickDeps)).toEqual([]);
    }
    const unranked = host(() => false);
    Object.defineProperty(unranked.app.session.online.runner!, 'verifiedThrough', { get: () => 600 });
    unranked.m.linkLost(); unranked.clock.ms = RECONNECT_MS;
    expect(unranked.m.tick(unranked.tickDeps)).toEqual([]);
  });

  /** Pauses `h`'s host side at 0:0 and lets the guest acknowledge it: a confirmed scoreless pause. */
  function confirmScoreless(h: ReturnType<typeof host>) {
    h.m.pause('menu');
    const state = h.channel.sent.filter(x => x.t === 'pause-state').at(-1);
    if (state?.t !== 'pause-state') throw new Error('no pause state sent');
    h.channel.deliver({ t: 'pause-state-ack', match: HS.seed, rev: state.rev, seq: state.accounts[1].seq, point: false });
    expect(h.app.session.online.control?.confirmedScoreless).toBe(true);
  }

  it('1410 AC-1 AC-3 a lost link in a confirmed scoreless pause waits RECONNECT_MS when ranked, 15 s when unranked', () => {
    const ranked = rankedHost(-1), unranked = host();
    for (const h of [ranked, unranked]) { confirmScoreless(h); h.clock.ms = 1_000; h.m.linkLost(); }
    expect(ranked.m.reconnectDeadline()).toBe(1_000 + RECONNECT_MS);
    expect(unranked.m.reconnectDeadline()).toBe(1_000 + SCORELESS_ABANDON_MS);
    ranked.clock.ms = 1_000 + SCORELESS_ABANDON_MS + 1;
    expect(ranked.m.tick(ranked.tickDeps)).toEqual([]);
    expect(ranked.m.view().phase).toBe('reconnecting');   // a link back between 15 and 60 s still resumes
  });

  it('1410 a ranked 0:0 link back between 15 and 60 s resumes the match: no end, no result', () => {
    const h = rankedHost(119, () => true, () => true);
    confirmScoreless(h); h.clock.ms = 1_000; h.m.linkLost();
    h.clock.ms = 1_000 + SCORELESS_ABANDON_MS + 15_000;
    expect(h.m.tick(h.tickDeps)).toEqual([]);
    const fresh = handChannel();
    h.m.linkRestored(fresh);
    fresh.deliver({ t: 'pause-sync', match: HS.seed, seq: 0, reason: null, point: false, serial: 0, reply: false, result: null });
    expect(h.m.view()).toMatchObject({ phase: 'paused-local', connectionAlive: true, endReason: null });
    expect(h.m.reconnectDeadline()).toBeNull();
    h.m.resume();
    expect(h.m.view().phase).toBe('playing');
    h.clock.ms = 1_000 + RECONNECT_MS + 1;   // past the old window too: nothing ends
    expect(h.m.tick(h.tickDeps)).toEqual([]);
    expect(h.m.view()).toMatchObject({ phase: 'playing', departureEnd: null });
  });

  it('2925 a new link that replaces a running one at once drops what the clock alignment measured on the old one', () => {
    const { m, app, clock } = host();
    let relinked = 0;
    const runner = app.session.online.runner!, original = runner.relinked;
    runner.relinked = () => { relinked++; original(); };
    clock.ms = 1_000; m.linkLost(); m.linkRestored(handChannel());   // no tick between the two: the runner never sees the match held
    expect(relinked).toBe(1);
  });

  it('1410 AC-2 after the ranked 0:0 window both seats agree with the server: no result before tick 120, a result from it', () => {
    const departures = (verified: number) => {
      const stayer = rankedHost(verified, () => true, () => true), leaver = rankedHost(verified, () => false);
      for (const h of [stayer, leaver]) { confirmScoreless(h); h.m.linkLost(); h.clock.ms = SCORELESS_ABANDON_MS; }
      const early = [stayer.m.tick(stayer.tickDeps), leaver.m.tick(leaver.tickDeps)];
      for (const h of [stayer, leaver]) h.clock.ms = RECONNECT_MS;
      return { early, after: [stayer.m.tick(stayer.tickDeps), leaver.m.tick(leaver.tickDeps)] };
    };
    const before = departures(118), from = departures(119);
    expect([before.early, from.early]).toEqual([[[], []], [[], []]]);
    expect(before.after).toEqual([[], []]);   // the server voids a silent leaver before tick 120 as `unattested`
    expect(from.after).toMatchObject([[{ kind: 'departure', outcome: { winner: 0 } }], [{ kind: 'departure', outcome: { winner: 1 } }]]);
  });

  it('a restored link sends sync and the match plays on', () => {
    const { m, channel, clock } = host();
    m.linkLost();
    const fresh = handChannel();
    clock.ms += 100;
    m.linkRestored(fresh);
    expect(m.view().connectionAlive).toBe(true);
    expect(fresh.sent.some(msg => msg.t === 'sync' || msg.t === 'pause-sync')).toBe(true);
    expect(channel.sent.some(msg => msg.t === 'sync')).toBe(false);
  });

  it('answers a repeated sync at most once per interval, from no earlier than the verified tick (#712)', () => {
    const { app, m, channel, clock, tickDeps } = host();
    const lockstep = app.session.online.lockstep!;
    m.pause('menu');   // the runner holds: the ticks below only judge deadlines and answer the waiting sync
    for (let t = 0; t < 100; t++) lockstep.pushLocal(t, IDLE);
    lockstep.outbox();
    const resent = () => { const n = channel.sent.filter(x => x.t === 'input').length; channel.sent.length = 0; return n; };
    const flood = { t: 'sync', match: HS.seed, next: 0, remoteNext: 0, verified: -1 } as const;
    for (let i = 0; i < 50; i++) channel.deliver(flood);
    expect(resent()).toBe(100);   // the first one, once
    clock.ms = SYNC_RESEND_MS - 1;
    channel.deliver({ ...flood, verified: 59 });
    expect(resent()).toBe(0);   // waits for the interval
    clock.ms = SYNC_RESEND_MS;
    m.tick(tickDeps);
    expect(resent()).toBe(100 - (59 + 1 - HS.delay));   // served on the next tick, never before the peer's verified frames
    m.tick(tickDeps);
    expect(resent()).toBe(0);
  });

  it('leave tells the other side, goes idle and stops listening', () => {
    const { m, channel } = host();
    m.leave();
    expect(channel.sent).toContainEqual({ t: 'leave', match: HS.seed });
    expect(m.view()).toMatchObject({ phase: 'idle', connectionAlive: false });
    channel.deliver({ t: 'leave', match: HS.seed });
    expect(m.view().phase).toBe('idle');
  });
  describe('give up (#2412)', () => {
    const setBreak = (h: ReturnType<typeof host>) => { h.app.session.match.sets = [1, 0]; h.app.session.match.setScores = [[15, 9]]; };

    it('the giver ends as the loser, tells the other side, keeps the link and the match is no leave', () => {
      const h = host(), { app, m, channel, tickDeps } = h;
      app.session.match.score = [1, 3];
      expect(m.giveUp()).toBe(true);
      expect(channel.sent).toContainEqual({ t: 'giveUp', match: HS.seed });
      expect(channel.sent.some(x => x.t === 'leave')).toBe(false);
      expect(m.view()).toMatchObject({ phase: 'ended', endReason: 'gaveUp', connectionAlive: true, departureEnd: { winner: 1, sets: [0, 0], score: [1, 3] } });
      expect(m.tick(tickDeps)).toEqual([{ kind: 'departure', outcome: { kind: 'departure', id: '4242:departure', winner: 1, evidence: { sets: [0, 0], score: [1, 3], setScores: [] } } }]);
      expect(m.tick(tickDeps)).toEqual([]);
    });

    it('the receiver wins the departure and reads that the opponent gave up', () => {
      const { app, m, channel, tickDeps } = host();
      app.session.match.score = [1, 3];
      channel.deliver({ t: 'giveUp', match: 1 });   // another match: no effect
      expect(m.view().phase).toBe('playing');
      channel.deliver({ t: 'giveUp', match: HS.seed });
      expect(m.view()).toMatchObject({ phase: 'ended', endReason: 'peerGaveUp', connectionAlive: true, departureEnd: { winner: 0, score: [1, 3] } });
      expect(m.tick(tickDeps)).toMatchObject([{ kind: 'departure', outcome: { winner: 0 } }]);
    });

    it('a give-up before the first point counts nothing on either side', () => {
      const giver = host(), stayer = host();
      expect(giver.m.giveUp()).toBe(true);
      stayer.channel.deliver({ t: 'giveUp', match: HS.seed });
      for (const h of [giver, stayer]) {
        expect(h.m.view()).toMatchObject({ phase: 'ended', departureEnd: null });
        expect(h.m.tick(h.tickDeps)).toEqual([]);
      }
      expect(giver.m.view().endReason).toBe('gaveUp');
      expect(stayer.m.view().endReason).toBe('peerGaveUp');
    });

    it('a ranked 0:0 give-up counts for the server like a quit: the giver loses, the other seat wins', () => {
      const giver = rankedHost(29), stayer = rankedHost(29);
      giver.m.giveUp(); stayer.channel.deliver({ t: 'giveUp', match: HS.seed });
      expect(giver.m.tick(giver.tickDeps)).toMatchObject([{ kind: 'departure', outcome: { winner: 1, evidence: { score: [0, 0] } } }]);
      expect(stayer.m.tick(stayer.tickDeps)).toMatchObject([{ kind: 'departure', outcome: { winner: 0 } }]);
    });

    it('in a set break the finished sets count, on both sides', () => {
      const giver = host(), stayer = host();
      setBreak(giver); setBreak(stayer);
      giver.m.giveUp(); stayer.channel.deliver({ t: 'giveUp', match: HS.seed });
      expect(giver.m.tick(giver.tickDeps)).toMatchObject([{ outcome: { winner: 1, evidence: { sets: [1, 0], setScores: [[15, 9]] } } }]);
      expect(stayer.m.tick(stayer.tickDeps)).toMatchObject([{ outcome: { winner: 0, evidence: { sets: [1, 0] } } }]);
    });

    it('in the countdown (nothing played yet) it ends uncounted', () => {
      const { app, m, tickDeps } = host();
      expect(app.session.match.score).toEqual([0, 0]);
      m.giveUp();
      expect(m.view()).toMatchObject({ phase: 'ended', departureEnd: null });
      expect(m.tick(tickDeps)).toEqual([]);
    });

    it('while paused, the giver can give up; the paused stayer ends too', () => {
      const giver = host(), stayer = host();
      for (const h of [giver, stayer]) h.app.session.match.score = [2, 0];
      giver.m.pause('menu'); stayer.m.pause('menu');
      giver.m.giveUp(); stayer.channel.deliver({ t: 'giveUp', match: HS.seed });
      expect(giver.m.view()).toMatchObject({ phase: 'ended', endReason: 'gaveUp' });
      expect(stayer.m.view()).toMatchObject({ phase: 'ended', endReason: 'peerGaveUp' });
    });

    it('is refused while the link is down: nothing sent, nothing ended, so the caller leaves and the other side hears a departure', () => {
      const giver = host();
      giver.app.session.match.score = [1, 3];
      giver.m.linkLost();
      expect(giver.m.view()).toMatchObject({ phase: 'reconnecting', connectionAlive: false });
      giver.channel.sent.length = 0;
      expect(giver.m.giveUp()).toBe(false);
      expect(giver.channel.sent).toEqual([]);
      expect(giver.m.view()).toMatchObject({ phase: 'reconnecting', departureEnd: null });
      // The leave path (no message on a dead link; the room closes): the staying side's window ends on the departure, as with `leave` today.
      giver.m.leave();
      expect(giver.m.view().phase).toBe('idle');
      const stayer = host(() => true, () => true);
      stayer.app.session.match.score = [3, 1];
      stayer.m.linkLost(); stayer.clock.ms = RECONNECT_MS;
      expect(stayer.m.tick(stayer.tickDeps)).toMatchObject([{ kind: 'departure', outcome: { kind: 'departure', winner: 0 } }]);
      expect(stayer.m.view()).toMatchObject({ phase: 'ended' });
    });

    it('is ignored when no match is live: idle, ended, after a settled result', () => {
      const idle = host(); idle.m.leave(); idle.channel.sent.length = 0;
      expect(idle.m.giveUp()).toBe(false);
      expect(idle.channel.sent).toEqual([]);
      idle.channel.deliver({ t: 'giveUp', match: HS.seed });
      expect(idle.m.view().phase).toBe('idle');
      const over = host();
      over.app.session.online.phase = 'ended'; over.app.session.online.endReason = 'over';
      over.channel.deliver({ t: 'giveUp', match: HS.seed });
      expect(over.m.view()).toMatchObject({ phase: 'ended', endReason: 'over', departureEnd: null });
      expect(over.m.giveUp()).toBe(false);
      expect(over.channel.sent.some(x => x.t === 'giveUp')).toBe(false);
    });

    it('both sides give up at once: each stays the loser of its own give-up, the late message changes nothing', () => {
      const a = host(), b = host();
      for (const h of [a, b]) h.app.session.match.score = [2, 1];
      a.m.giveUp(); b.m.giveUp();
      a.channel.deliver({ t: 'giveUp', match: HS.seed }); b.channel.deliver({ t: 'giveUp', match: HS.seed });
      expect(a.m.view()).toMatchObject({ endReason: 'gaveUp', departureEnd: { winner: 1 } });
      expect(b.m.view()).toMatchObject({ endReason: 'gaveUp', departureEnd: { winner: 1 } });
      expect(a.m.tick(a.tickDeps)).toHaveLength(1);
      expect(a.m.tick(a.tickDeps)).toEqual([]);
    });

    it('a give-up after the other side left changes nothing', () => {
      const { m, channel, app } = host();
      app.session.match.score = [1, 0];
      channel.deliver({ t: 'leave', match: HS.seed });
      channel.deliver({ t: 'giveUp', match: HS.seed });
      expect(m.view()).toMatchObject({ endReason: 'left', departureEnd: { winner: 0 } });
    });
  });

  it('tick yields the forfeit exactly once over many ticks, with no sinks', () => {
    const { m, tickDeps, events } = forfeited();
    events.push(...[...Array(20)].flatMap(() => m.tick(tickDeps)));
    expect(m.view()).toMatchObject({ phase: 'ended', endReason: 'forfeit' });
    expect(events).toEqual([{ kind: 'forfeit', winner: 1 }]);
  });

  it('leave resets the pause figures to their defaults', () => {
    const { m, clock } = host();
    m.pause('menu'); clock.ms += 5_000;
    expect(m.view().pauseBudgetLeft).toEqual([25, 30]);
    m.leave();
    expect(m.view()).toMatchObject({ pauseBudgetLeft: [30, 30], pauseHeld: false, canEndPause: false, pauseRemote: null, reconnectLeft: 0 });
  });

  it('preview deep-copies the rules and looks: later edits of the source do not reach the view', () => {
    const { m } = host();
    const src = { rules: { ...RULES, custom: { ...CUSTOM_DEFAULT } }, cosmetics: [cos('Ann', 'Rot'), cos('Bo', 'Blau')] as const };
    m.preview(src);
    src.rules.custom.gravity = 99; src.cosmetics[0].name = 'changed';
    expect(m.view().cosmetics[0].name).toBe('Ann');
    expect(m.view().rules.custom).toEqual(CUSTOM_DEFAULT);
  });

  it('an ended match with a result holds it, and a lost then restored link replays it', () => {
    const { m, clock, tickDeps } = forfeited();
    m.tick(tickDeps);
    expect(m.view().phase).toBe('ended');
    expect(m.holdsResult()).toBe(true);
    m.linkLost();
    expect(m.view().phase).toBe('ended');
    const fresh = handChannel();
    clock.ms += 100;
    m.linkRestored(fresh);
    expect(m.view().connectionAlive).toBe(true);
    expect(fresh.sent.some(msg => msg.t === 'pause-sync' && msg.result?.reason === 'forfeit')).toBe(true);   // the result goes out again on the new link
  });

  it('2950 an online start drops the rules and seasons of a continued local match', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
    s.resumedRules = { ...HS.rules, mode: 'bot' } as never; s.resumedSeasons = ['weekFairy'];
    onlineMatch(app).start({ result: HS, side: 0, channel: handChannel(), build: 'b' });
    expect([s.resumedRules, s.resumedSeasons]).toEqual([null, null]);
  });

  it('2109 AC-2 a new start keeps no per-match field of the last match', () => {
    const clock = () => 0, present = () => true, peerGone = () => false;
    const start = (app: AppState) => onlineMatch(app).start({ result: HS, side: 0, channel: handChannel(), build: 'b', now: clock, present, peerGone });
    const clean = createAppState({ createFxState, rng: seededRng(1) });
    start(clean);
    const { app } = host();
    const marks = dirty(app);
    start(app);
    const o = app.session.online as unknown as Fields, c = clean.session.online as unknown as Fields;
    for (const [k, mark] of marks) {
      if (typeof mark === 'object' || typeof mark === 'function') expect(o[k], k).not.toBe(mark);   // a fresh object, a handshake value or null
      else expect(o[k], k).toEqual(c[k]);   // a primitive: what a start on a clean state has
    }
  });

  it('2109 AC-2 leave puts every per-match field back to freshOnlineMatch()', () => {
    const { app, m } = host();
    dirty(app);
    m.leave();
    const o = app.session.online as unknown as Fields, fresh = freshOnlineMatch() as unknown as Fields;
    for (const k of Object.keys(fresh)) expect(o[k], k).toEqual(loose(fresh[k]));
  });
});

it('3065 an online match that takes over ends the trial, also for the bot match after it', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  selectTrial(s, { typed: { ...MOVES_STANDARD, spikePower: 1.2 }, now: MOVES_STANDARD, plays: 'typed' });
  onlineMatch(app).start({ result: HS, side: 0, channel: handChannel(), build: 'b', now: () => 0, present: () => true, peerGone: () => false });
  s.mode = 'bot';
  expect(trialMatch(s)).toBeNull(); expect(s.matchVariant).toBeNull();
  selectPlaytest(s, 1);
  onlineMatch(app).start({ result: HS, side: 0, channel: handChannel(), build: 'b', now: () => 0, present: () => true, peerGone: () => false });
  expect(s.matchVariant?.kind).toBe('playtest');   // only the trial ends here
});
