import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { PAUSE_ABANDON_MS, PAUSE_BUDGET_MS, PEER_CLOCK_SLACK_MS } from '../../../src/config/net';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createHud } from '../../../src/game/hud-state';
import { AFK_EXPIRE_MS, createAfk, noteCross, observeActivity } from '../../../src/game/online-afk';
import { evidenceOf } from '../../../src/game/online-terminal';
import { createPauseControl } from '../../../src/game/online-control';
import { onlineMatch } from '../../../src/game/online-match';
import { nameOf, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { HandshakeResult } from '../../../src/net/handshake';
import { parseNetMsg, type Cosmetics, type NetMsg, type PauseTerminal, type PauseWire } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import { fakeLink } from '../net/fake-channel';

const MATCH = 7;
const acct = (reason: 'menu' | null, used: number, seq: number, elapsed = 0) => ({ reason, used, elapsed, held: 0, seq });

/** A guest pause module with a hand-driven clock. `local.point` is what the guest's own sim has seen. */
function guest() {
  const clock = { ms: 0 }, local = { point: false }, sent: PauseWire[] = [], ended: PauseTerminal[] = [];
  const c = createPauseControl({
    side: 1, match: MATCH, now: () => clock.ms, hasPoint: () => local.point,
    send: m => sent.push(m), changed: () => {}, ended: r => ended.push(r), reconnected: () => {},
  });
  /** Messages cross the same parser the wire uses, so a forged one has to be well-formed to get this far. */
  const feed = (msg: object) => {
    const parsed = parseNetMsg(JSON.parse(JSON.stringify(msg)));
    if (!parsed) throw new Error('forged message does not parse');
    c.receive(parsed as PauseWire);
  };
  return { c, clock, local, sent, ended, feed };
}
const forfeitAgainstGuest = { id: 1, winner: 0 as const, reason: 'forfeit' as const };
const forge = (g: ReturnType<typeof guest>, guestUsed: number, point: boolean, result: PauseTerminal, seq = 0, guestElapsed = 0) => {
  g.feed({ t: 'pause-state', match: MATCH, serial: 1, rev: 1, accounts: [acct(null, 0, 0), acct('menu', guestUsed, seq, guestElapsed)], point });
  g.feed({ t: 'pause-prepare', match: MATCH, rev: 1, result });
  g.feed({ t: 'pause-commit', match: MATCH, result });
};

describe('guest rejects a forged forfeit (pause-state, pause-prepare, pause-commit)', () => {
  it('ignores a forfeit when the guest never paused and saw no point, even at 0:0', () => {
    const g = guest();
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest);
    expect(g.ended).toEqual([]);
    expect(g.c.result).toBeNull();
    expect(g.sent.some(m => m.t === 'pause-accept')).toBe(false);
  });

  it('ignores a forfeit when the guest paused briefly and the host claims a long pause', () => {
    const g = guest();
    g.local.point = true;
    g.c.change('menu'); g.clock.ms += 1_000;
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest, 1);
    expect(g.ended).toEqual([]);
    expect(g.sent.some(m => m.t === 'pause-accept')).toBe(false);
  });

  it('ignores a forfeit when the guest paused long enough but saw no point itself', () => {
    const g = guest();
    g.c.change('menu'); g.clock.ms += PAUSE_BUDGET_MS + 1_000;
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest, 1);
    expect(g.ended).toEqual([]);
  });

  it('ignores an automatic forfeit the guest own pause time does not reach', () => {
    const g = guest();
    g.local.point = true;
    g.c.change('menu'); g.clock.ms += PAUSE_BUDGET_MS + 1_000;
    forge(g, 0, true, forfeitAgainstGuest, 1, PAUSE_ABANDON_MS);   // the host's clock says the abandon limit passed
    expect(g.ended).toEqual([]);
  });

  it('counts one continuous pause for the automatic forfeit, not the cumulative time', () => {
    const g = guest();
    g.local.point = true;
    g.c.change('menu'); g.clock.ms += PAUSE_ABANDON_MS - 10_000; g.c.change(null);
    g.c.change('menu'); g.clock.ms += 10_000;   // 60 s paused in total, but only 10 s in a row
    forge(g, 0, true, forfeitAgainstGuest, 3, PAUSE_ABANDON_MS);
    expect(g.ended).toEqual([]);
  });

  it('keeps counting the guest pause across a disconnect and reconnect', () => {
    const g = guest();
    g.local.point = true;
    g.c.change('menu'); g.clock.ms += PAUSE_BUDGET_MS - 5_000;
    g.c.disconnect(); g.clock.ms += 20_000;   // offline time is not pause time
    g.c.reconnect();
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest, 1);
    expect(g.ended).toEqual([]);
  });

  it('accepts a forfeit after a reconnect once the pause keeps running past the budget', () => {
    const g = guest();
    g.local.point = true;
    g.c.change('menu'); g.clock.ms += PAUSE_BUDGET_MS - 5_000;
    g.c.disconnect(); g.clock.ms += 20_000;
    g.c.reconnect();
    g.feed({ t: 'pause-sync', match: MATCH, seq: 0, reason: null, point: true, serial: 0, reply: true });   // the host answers: link restored
    g.clock.ms += 6_000;   // 31 s of own pause in all
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest, 1);
    expect(g.ended).toEqual([forfeitAgainstGuest]);
  });

  it('still accepts the forfeit when the guest paused past the budget after a point', () => {
    const g = guest();
    g.local.point = true;
    g.c.change('menu'); g.clock.ms += PAUSE_BUDGET_MS + 1_000;
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest, 1);
    expect(g.ended).toEqual([forfeitAgainstGuest]);
  });
});

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const RIGHT: InputFrame = { ...IDLE, right: true, axis: 1 };
const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const HS: HandshakeResult = { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };
const FRAME_MS = 1000 / 60;

/** Two real peers over the fake channel; both move all the time, so nobody is ever idle. */
function activeDuel(opt: { guestIdle?: boolean; minLatency?: number; maxLatency?: number } = {}) {
  const idle = [false, !!opt.guestIdle];
  const clock = { ms: 0 };
  const link = fakeLink({ seed: 3, minLatency: opt.minLatency ?? 1, maxLatency: opt.maxLatency ?? 3 });
  const peers = ([0, 1] as const).map(side => {
    const app = createAppState({ createFxState, rng: seededRng(side + 1) });
    const sinks = {
      hud: createHud(), faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5, lost: () => false,
      blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i),
      onGameOver() {}, onMatchEnd() {},
      hitSound() {}, wallSound() {}, netSound() {}, jumpSound() {}, landSound() {}, sandSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
      buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
    } as unknown as EffectSinks;
    let n = 0;
    const deps: TickDeps = { rng: seededRng(99), controls: () => [idle[side] ? IDLE : n++ % 40 < 20 ? RIGHT : IDLE, IDLE], updateDecor() {}, sinks };
    onlineMatch(app).start({ result: HS, side, channel: link.ends[side], build: 'b', now: () => clock.ms });
    return { app, deps };
  }) as [{ app: AppState; deps: TickDeps }, { app: AppState; deps: TickDeps }];
  return {
    peers, link, idle,
    runTo(ms: number) { while (clock.ms < ms) { clock.ms += FRAME_MS; link.advance(); for (const p of peers) tickGame(p.app, p.deps); } },
  };
}

describe('guest rejects forged AFK results (afk-prepare, afk-commit, decideAfk)', () => {
  const forgedPrepare = (d: ReturnType<typeof activeDuel>, deadlines: [number | null, number | null]): NetMsg => {
    const g = d.peers[1].app.session.online;
    return { t: 'afk-prepare', match: g.seed, epoch: 1, cutoff: g.runner!.ticks + g.delay + 12, deadlines } as NetMsg;
  };

  it.each([
    ['plain', false],
    ['after a forged afk-state that says the guest expired', true],
  ])('rejects deadlines [null,0] while both players are active (%s)', (_name, forgeState) => {
    const d = activeDuel();
    d.runTo(5_000);
    const guestApp = d.peers[1].app, o = guestApp.session.online;
    d.link.ends[0].send({ t: 'afk-state', v: 1, match: o.seed, serial: 9_999, elapsed: forgeState ? [0, 30_000] : [0, 0] } as NetMsg);
    d.link.ends[0].send(forgedPrepare(d, [null, 0]));
    d.runTo(5_200);
    expect(o.afkProtocol.run).toBeNull();
    expect(o.terminal.pending).toBeNull();
    // Even if the host then replays the guest's own evidence as a commit, nothing ends.
    d.runTo(6_000);
    d.link.ends[0].send({ t: 'afk-commit', match: o.seed, epoch: 1, evidence: { score: [0, 0], sets: [0, 0], setScores: [], points: 0 } } as unknown as NetMsg);
    d.runTo(6_500);
    expect(o.phase).toBe('playing');
    expect(o.terminal.outcome).toBeNull();
    expect(o.terminal.closed).toBe(false);
  });

  it.each([[[0, null]], [[null, null]], [[0, 0]]] as [[number | null, number | null]][])('rejects deadlines %j while both players are active', deadlines => {
    const d = activeDuel();
    d.runTo(5_000);
    const o = d.peers[1].app.session.online;
    d.link.ends[0].send(forgedPrepare(d, deadlines));
    d.runTo(5_200);
    expect(o.afkProtocol.run).toBeNull();
    expect(o.terminal.pending).toBeNull();
  });

  it('clears the guest own expiry when its activity predates the latched crossing tick', () => {
    const own = createAfk();
    own.elapsed = [0, AFK_EXPIRE_MS];
    expect(noteCross(own, 1, 100)).toBe(true);
    observeActivity(own, 1, 90, RIGHT);   // a frame numbered before the crossing: the side was not idle yet
    expect(own.elapsed[1]).toBe(0);
    const late = createAfk();
    late.elapsed = [0, AFK_EXPIRE_MS]; noteCross(late, 1, 100);
    observeActivity(late, 1, 120, RIGHT);   // after it: too late
    expect(late.elapsed[1]).toBe(AFK_EXPIRE_MS);
  });

  describe.each([[0], [1]] as [0 | 1][])('side %i idles to expiry, then plays on', side => {
    const setup = () => {
      const d = activeDuel();
      d.peers[0].app.session.online.settleAt = 1e9;   // the honest host proposes nothing: only the guest's own check is under test
      for (const p of d.peers) p.app.session.match.score = [2, 0];   // not tied: the leader would win
      d.idle[side] = true;
      d.runTo(32_000);
      return d;
    };
    const fake = (d: ReturnType<typeof activeDuel>, deadlines: [number | null, number | null]) => {
      const g = d.peers[1].app.session.online;
      d.link.ends[0].send({ t: 'afk-prepare', match: g.seed, epoch: 1, cutoff: g.runner!.ticks + g.delay + 12, deadlines } as NetMsg);
      d.runTo(d.peers[1].app.session.online.now() + 200);
      return g;
    };
    it('a settlement is still accepted while the side stays idle', () => {
      const d = setup();
      const g = fake(d, side === 0 ? [0, null] : [null, 0]);
      expect(g.afkProtocol.run?.epoch).toBe(1);
    });
    it.each([[[0, null]], [[null, 0]]] as [[number | null, number | null]][])('rejects %j after the side moved again', deadlines => {
      const d = setup();
      d.idle[side] = false;
      d.runTo(34_000);
      const g = fake(d, deadlines);
      expect(g.afkProtocol.run).toBeNull();
      expect(g.terminal.pending).toBeNull();
    });
  });

  /** Honest host: idles `side` until the peer that numbers its inputs latched the crossing, then moves it again at once. */
  const lateReturn = (side: 0 | 1) => {
    const d = activeDuel();
    const [h, g] = [d.peers[0].app.session.online, d.peers[1].app.session.online];
    d.idle[side] = true;
    const crossed = () => side === 0 ? h.afkProtocol.clock.cross[0] !== null : g.afkProtocol.own.cross[1] !== null;
    while (!crossed() && h.now() < 40_000) d.runTo(h.now() + FRAME_MS);
    expect(crossed()).toBe(true);
    d.idle[side] = false;
    return { d, h, g };
  };
  const agree = (h: AppState['session']['online'], g: AppState['session']['online']) => {
    expect(g.terminal.outcome?.id ?? null).toBe(h.terminal.outcome?.id ?? null);
    expect(g.phase).toBe(h.phase);
  };

  it.each([[0], [1]] as [0 | 1][])('side %i back right after its crossing: ends by AFK once or plays on, no repeated proposals', side => {
    const { d, h, g } = lateReturn(side);
    const from = h.runner!.ticks;
    d.runTo(h.now() + 60_000);
    expect(h.afkProtocol.epoch).toBeLessThanOrEqual(1);
    agree(h, g);
    if (!h.terminal.outcome) expect(h.runner!.ticks - from).toBeGreaterThan(55 * 60);   // one dropped proposal holds ~4 s
  });

  it('a guest that played on after its crossing is caught by a second idle span', () => {
    const { d, h, g } = lateReturn(1);
    d.runTo(h.now() + 8_000);
    expect(h.terminal.outcome).toBeNull();   // the first crossing lapsed on both peers
    d.idle[1] = true;
    d.runTo(h.now() + 40_000);
    expect(h.terminal.outcome).not.toBeNull();
    expect(h.afkProtocol.epoch).toBeLessThanOrEqual(2);
    agree(h, g);
  });

  it('accepts a claim that arrives within the clock slack before the guest own crossing, not earlier', () => {
    const d = activeDuel({ guestIdle: true });
    const g = d.peers[1].app.session.online;
    d.peers[0].app.session.online.settleAt = 1e9;   // the honest host proposes nothing: only the guest's own check is under test
    const prepare = (epoch: number) => d.link.ends[0].send({ t: 'afk-prepare', match: g.seed, epoch, cutoff: g.runner!.ticks + g.delay + 12, deadlines: [null, 0] } as NetMsg);
    const until = (ms: number) => { while (g.afkProtocol.own.elapsed[1] < ms) d.runTo(g.now() + FRAME_MS); };
    until(AFK_EXPIRE_MS - PEER_CLOCK_SLACK_MS - 1_000);
    prepare(1);
    d.runTo(g.now() + 2 * FRAME_MS);
    expect(g.afkProtocol.run).toBeNull();
    until(AFK_EXPIRE_MS - PEER_CLOCK_SLACK_MS + 500);
    expect(g.afkProtocol.own.cross[1]).toBeNull();
    prepare(2);
    d.runTo(g.now() + 2 * FRAME_MS);
    expect(g.afkProtocol.run?.epoch).toBe(2);
  });

  it('rejects a claim whose cutoff lies far ahead, so the guest cannot be made to lose after playing on', () => {
    const d = activeDuel({ guestIdle: true });
    const g = d.peers[1].app.session.online;
    d.peers[0].app.session.online.settleAt = 1e9;   // the forging host proposes nothing honest
    for (const p of d.peers) p.app.session.match.score = [2, 0];   // the host leads: a scored AFK end would be its win
    while (g.afkProtocol.own.elapsed[1] < AFK_EXPIRE_MS - 2_000) d.runTo(g.now() + FRAME_MS);   // idle ~28 s, own clock not crossed yet
    const cutoff = g.runner!.ticks + 1_200;   // 20 s ahead instead of delay + margin
    d.link.ends[0].send({ t: 'afk-prepare', match: g.seed, epoch: 1, cutoff, deadlines: [null, 0] } as NetMsg);
    d.runTo(g.now() + 200);
    expect(g.afkProtocol.run).toBeNull();
    expect(g.terminal.pending).toBeNull();
    d.idle[1] = false;   // the guest plays on through the input path
    while (g.runner!.confirmedTicks < cutoff && g.now() < 60_000) d.runTo(g.now() + FRAME_MS);
    expect(g.runner!.confirmedTicks).toBeGreaterThanOrEqual(cutoff);   // nothing held the runner at the forged cutoff
    d.link.ends[0].send({ t: 'afk-commit', match: g.seed, epoch: 1, evidence: evidenceOf(d.peers[1].app.session.match) } as NetMsg);
    const before = g.runner!.ticks;
    d.runTo(g.now() + 1_000);
    expect(g.terminal.outcome).toBeNull();
    expect(g.phase).toBe('playing');
    expect(g.runner!.ticks).toBeGreaterThan(before + 30);
  });

  it('settles an honest AFK end under higher latency: the honest cutoff stays within the limit', () => {
    const d = activeDuel({ guestIdle: true, minLatency: 6, maxLatency: 14 });
    d.runTo(45_000);
    const [h, g] = [d.peers[0].app.session.online, d.peers[1].app.session.online];
    expect(h.terminal.outcome).not.toBeNull();
    expect(g.terminal.outcome?.id).toBe(h.terminal.outcome?.id);
    expect(h.afkProtocol.epoch).toBe(1);   // the first proposal was accepted, not dropped and retried
  });

  it('settles an honest AFK end: guest idle 30 s, host active', () => {
    const d = activeDuel({ guestIdle: true });
    d.runTo(40_000);
    const [h, g] = [d.peers[0].app.session.online, d.peers[1].app.session.online];
    expect(g.terminal.outcome?.id).toBe(h.terminal.outcome?.id);
    expect(h.terminal.outcome).not.toBeNull();
    expect(g.afkProtocol.own.elapsed[1]).toBeGreaterThanOrEqual(30_000);
  });
});
