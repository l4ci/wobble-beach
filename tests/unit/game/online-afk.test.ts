import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createHud } from '../../../src/game/hud-state';
import { linkLost, linkRestored, startOnline } from '../../../src/game/online';
import { AFK_EXPIRE_MS, AFK_MAX_STEP_MS, AFK_WARN_MS, AFK_STALL_MS, noteProgress, advanceAfk, adoptAfk, afkSide, createAfk, noteCross, observeActivity, takeSnapshot } from '../../../src/game/online-afk';
import { decideAfk, type AfkOutcome } from '../../../src/game/online-terminal';
import { nameOf, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { HandshakeResult } from '../../../src/net/handshake';
import { parseAfkWire, type Cosmetics, type NetMsg } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, Side } from '../../../src/sim/types';
import { fakeLink } from '../net/fake-channel';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const RIGHT: InputFrame = { ...IDLE, right: true, axis: 1 };

describe('AFK reducer (pure, injected time)', () => {
  it('warns exactly at 15000 ms of eligible inactivity and counts 15 s down', () => {
    const s = createAfk();
    advanceAfk(s, 0, true);
    advanceAfk(s, AFK_WARN_MS - 1, true);
    expect(afkSide(s, 0)).toEqual({ warning: false, left: 15 });
    advanceAfk(s, AFK_WARN_MS, true);
    expect(afkSide(s, 0)).toEqual({ warning: true, left: 15 });
    advanceAfk(s, AFK_WARN_MS + 1, true);
    expect(afkSide(s, 0).left).toBe(15);
    advanceAfk(s, AFK_EXPIRE_MS - 1000, true);
    expect(afkSide(s, 1)).toEqual({ warning: true, left: 15 - 14 });
    advanceAfk(s, AFK_EXPIRE_MS + 5000, true);
    expect(afkSide(s, 1)).toEqual({ warning: true, left: 0 });
  });

  it('clears the warning of the side that moves and leaves the other alone', () => {
    const s = createAfk();
    advanceAfk(s, 0, true); advanceAfk(s, 16_000, true);
    observeActivity(s, 0, 10, RIGHT);
    expect([afkSide(s, 0).warning, afkSide(s, 1).warning]).toEqual([false, true]);
  });

  it('counts a held jump as activity, neutral frames and unchanged drag targets as none', () => {
    const s = createAfk();
    advanceAfk(s, 0, true); advanceAfk(s, 10_000, true);
    observeActivity(s, 0, 1, IDLE);
    observeActivity(s, 0, 2, { ...IDLE, dragX: 300 });   // first target seen: the drag starts
    advanceAfk(s, 12_000, true);
    observeActivity(s, 0, 3, { ...IDLE, dragX: 300 });   // same target held still
    advanceAfk(s, 26_000, true);
    expect(afkSide(s, 0).warning).toBe(true);
    observeActivity(s, 0, 4, { ...IDLE, jump: true });
    expect(afkSide(s, 0).warning).toBe(false);
  });

  it('treats a faint but deliberate stick or tilt value as activity, and drift below the entry level as none', () => {
    const s = createAfk();
    advanceAfk(s, 0, true); advanceAfk(s, 10_000, true);
    observeActivity(s, 0, 1, { ...IDLE, axis: 0.05 });   // drift
    advanceAfk(s, 16_000, true);
    expect(afkSide(s, 0).warning).toBe(true);
    observeActivity(s, 0, 2, { ...IDLE, axis: 0.12 });   // a deliberate nudge just past the source dead zone
    expect(afkSide(s, 0).warning).toBe(false);
  });

  it('keeps a held stick active while it sags towards the dead zone (hysteresis), but not a fresh faint value', () => {
    const s = createAfk();
    advanceAfk(s, 0, true);
    observeActivity(s, 0, 1, { ...IDLE, axis: 0.6 });
    advanceAfk(s, 16_000, true);
    observeActivity(s, 0, 2, { ...IDLE, axis: 0.04 });   // still held, only sagging
    expect(afkSide(s, 0).warning).toBe(false);
    observeActivity(s, 0, 3, { ...IDLE, axis: 0 });
    advanceAfk(s, 32_000, true);
    observeActivity(s, 0, 4, { ...IDLE, axis: 0.04 });   // released, now just noise
    expect(afkSide(s, 0).warning).toBe(true);
  });

  it('counts a moving drag target but not sub-threshold jitter of a stationary finger', () => {
    const s = createAfk();
    advanceAfk(s, 0, true);
    observeActivity(s, 0, 1, { ...IDLE, dragX: 300 });
    advanceAfk(s, 16_000, true);
    observeActivity(s, 0, 2, { ...IDLE, dragX: 301 });
    observeActivity(s, 0, 3, { ...IDLE, dragX: 299 });
    expect(afkSide(s, 0).warning).toBe(true);
    observeActivity(s, 0, 4, { ...IDLE, dragX: 340 });
    expect(afkSide(s, 0).warning).toBe(false);
  });

  it('noteProgress calls the input stalled only after confirmation has not advanced for the stall time', () => {
    const s = createAfk();
    expect(noteProgress(s, 5, 0, true)).toBe(false);
    expect(noteProgress(s, 5, AFK_STALL_MS - 1, true)).toBe(false);
    expect(noteProgress(s, 5, AFK_STALL_MS + 1, true)).toBe(true);
    expect(noteProgress(s, 6, AFK_STALL_MS + 2, true)).toBe(false);   // recovered
    expect(noteProgress(s, 6, 10 * AFK_STALL_MS, false)).toBe(false);   // a hold is not a stall
    expect(noteProgress(s, 6, 10 * AFK_STALL_MS + 10, true)).toBe(false);
  });

  it('ignores a replayed or older activity frame, so it cannot reset the clock again', () => {
    const s = createAfk();
    advanceAfk(s, 0, true);
    observeActivity(s, 0, 5, RIGHT);
    advanceAfk(s, 16_000, true);
    expect(afkSide(s, 0).warning).toBe(true);
    observeActivity(s, 0, 5, RIGHT);
    observeActivity(s, 0, 3, RIGHT);
    expect(afkSide(s, 0).warning).toBe(true);
    observeActivity(s, 0, 6, RIGHT);
    expect(afkSide(s, 0).warning).toBe(false);
  });

  it('does not run while the match is not eligible (pause, lost link) and resumes without a jump', () => {
    const s = createAfk();
    advanceAfk(s, 0, true); advanceAfk(s, 10_000, true);
    advanceAfk(s, 40_000, false);
    expect(afkSide(s, 0)).toEqual({ warning: false, left: 15 });
    advanceAfk(s, 45_000, true);
    expect(afkSide(s, 0).warning).toBe(true);
  });

  it('host snapshots go out at a steady rate and at once when a warning flips; the guest adopts only newer ones', () => {
    const host = createAfk(), guest = createAfk();
    advanceAfk(host, 0, true);
    const first = takeSnapshot(host, 0)!;
    expect(first).not.toBeNull();
    expect(takeSnapshot(host, 100)).toBeNull();
    advanceAfk(host, 15_000, true);
    const warn = takeSnapshot(host, 15_000)!;
    expect(warn.serial).toBeGreaterThan(first.serial);
    expect(warn.elapsed[0]).toBe(AFK_WARN_MS);
    advanceAfk(guest, 70_000, true);
    expect(adoptAfk(guest, warn, 70_000)).toBe(true);
    expect(afkSide(guest, 1).warning).toBe(true);
    expect(adoptAfk(guest, first, 70_100)).toBe(false);
    expect(afkSide(guest, 1).warning).toBe(true);
  });
});

describe('AfkWire validation', () => {
  const ok = { t: 'afk-state', v: 1, match: 7, serial: 3, elapsed: [100, 15_000] };
  it('accepts a well-formed current-version message', () => expect(parseAfkWire(ok)).toEqual(ok));
  it.each([
    ['unknown version', { ...ok, v: 2 }],
    ['negative elapsed', { ...ok, elapsed: [-1, 0] }],
    ['NaN elapsed', { ...ok, elapsed: [Number.NaN, 0] }],
    ['wrong arity', { ...ok, elapsed: [1] }],
    ['fractional serial', { ...ok, serial: 1.5 }],
    ['string match', { ...ok, match: '7' }],
    ['huge elapsed', { ...ok, elapsed: [0, 1e12] }],
    ['not an object', 'afk-state'],
  ])('rejects %s', (_, bad) => expect(parseAfkWire(bad)).toBeNull());
});

const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const HS: HandshakeResult = { rules: RULES, seed: 4242, maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };
const FRAME_MS = 1000 / 60;

interface Peer { app: AppState; deps: TickDeps; samples: { n: number }; busy: { on: boolean }; scored: AfkOutcome[]; over: Side[] }
function duel(seed = 3, origins: [number, number] = [0, 0], duplicate = 0) {
  const clock = { ms: 0 };
  const link = fakeLink({ seed, minLatency: 1, maxLatency: 3, duplicate });
  /** While `on`, everything the guest sends is held back (the socket stays open); turning it off delivers it all. */
  const cut = { on: false, held: [] as NetMsg[] };
  const guestEnd = link.ends[1], rawSend = guestEnd.send.bind(guestEnd);
  guestEnd.send = msg => { if (cut.on) cut.held.push(msg); else rawSend(msg); };
  const release = () => { cut.on = false; for (const m of cut.held.splice(0)) rawSend(m); };
  const peers = ([0, 1] as const).map(side => {
    const app = createAppState({ rng: seededRng(side + 1), ballStyleCount: 14 });
    const scored: AfkOutcome[] = [], over: Side[] = [];
    const sinks = {
      hud: createHud(), faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5,
      blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i),
      onOnlineForfeit() {}, onGameOver: (w: Side) => over.push(w), onOnlineAfk: (o: AfkOutcome) => scored.push(o),
      hitSound() {}, wallSound() {}, netSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
      buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
    } as unknown as EffectSinks;
    const samples = { n: 0 }, busy = { on: side === 1 };
    const deps: TickDeps = { rng: seededRng(99), controls: () => { samples.n++; return [busy.on && samples.n % 40 < 20 ? RIGHT : IDLE, IDLE]; }, updateDecor() {}, sinks };
    startOnline(app, { result: HS, side, channel: link.ends[side], build: 'b', now: () => clock.ms + origins[side] });
    return { app, deps, samples, busy, scored, over };
  }) as [Peer, Peer];
  return {
    peers, clock, cut, release, link,
    runTo(ms: number) { while (clock.ms < ms) { clock.ms += FRAME_MS; link.advance(); for (const p of peers) tickGame(p.app, p.deps); } },
    ticks: (p: Peer) => p.app.session.online.runner?.ticks ?? 0,
  };
}
const view = (p: Peer) => p.app.session.online.afk ?? [];

describe('two peers: idle host side, active guest side (AC-1, AC-2)', () => {
  it('shows nothing before 15 s of inactivity on either peer', () => {
    const d = duel(); d.runTo(14_000);
    expect(d.peers.map(p => view(p).map(v => v.warning))).toEqual([[false, false], [false, false]]);
  });

  it('warns both peers about the idle side with a 15 s countdown while play goes on', () => {
    const d = duel(); d.runTo(15_300);
    for (const p of d.peers) {
      expect(view(p).map(v => v.warning)).toEqual([true, false]);
      expect(view(p)[0]!.left).toBeGreaterThanOrEqual(14);
      expect(view(p)[0]!.left).toBeLessThanOrEqual(15);
    }
    const before = d.peers.map(d.ticks);
    d.runTo(17_000);
    d.peers.forEach((p, i) => expect(d.ticks(p)).toBeGreaterThan(before[i]! + 60));
    expect(d.peers.map(p => p.app.session.online.phase)).toEqual(['playing', 'playing']);
  });

  it('keeps the countdown agreeing across peers with different clock origins', () => {
    const d = duel(5, [800_000, 2_000]); d.runTo(20_000);
    const lefts = d.peers.map(p => view(p)[0]!.left);
    expect(Math.abs(lefts[0]! - lefts[1]!)).toBeLessThanOrEqual(1);
    expect(lefts[0]).toBeLessThanOrEqual(11);
  });

  it('clears the warning on both peers when the idle side moves', () => {
    const d = duel(); d.runTo(16_000);
    expect(view(d.peers[1]).map(v => v.warning)).toEqual([true, false]);
    d.peers[0].busy.on = true;
    d.runTo(17_500);
    expect(d.peers.map(p => view(p).map(v => v.warning))).toEqual([[false, false], [false, false]]);
  });

  it('samples the local input exactly once per admitted tick', () => {
    const d = duel(); d.runTo(3_000);
    for (const p of d.peers) expect([0, 1]).toContain(p.samples.n - d.ticks(p));
  });
});


describe('AFK expiry bookkeeping (pure)', () => {
  const expired = (): ReturnType<typeof createAfk> => { const s = createAfk(); advanceAfk(s, 0, true); advanceAfk(s, AFK_EXPIRE_MS + 40, true); return s; };

  it('records the eligible-time deadline of each side, unaffected by overshoot', () => {
    const s = createAfk();
    advanceAfk(s, 0, true); advanceAfk(s, 10_000, true);
    observeActivity(s, 1, 5, RIGHT);
    advanceAfk(s, 41_000, true);
    expect(s.deadline).toEqual([30_000, 40_000]);
  });

  it('activity at or after the latched cutoff tick cannot rescue; earlier activity delivered late does', () => {
    const late = expired(); noteCross(late, 0, 100);
    observeActivity(late, 0, 100, RIGHT);
    expect(late.elapsed[0]).toBe(AFK_EXPIRE_MS);
    const early = expired(); noteCross(early, 0, 100);
    observeActivity(early, 0, 90, RIGHT);
    expect(early.elapsed[0]).toBe(0);
    expect(early.cross[0]).toBeNull();
  });

  it('activity seen before the remote side reports its crossing counts only if it came before that tick', () => {
    const a = expired(); observeActivity(a, 1, 150, RIGHT);
    expect(a.elapsed[1]).toBe(AFK_EXPIRE_MS);
    expect(noteCross(a, 1, 160)).toBe(true);
    expect(a.elapsed[1]).toBe(0);
    const b = expired(); observeActivity(b, 1, 150, RIGHT);
    noteCross(b, 1, 150);
    expect(b.elapsed[1]).toBe(AFK_EXPIRE_MS);
    expect(b.cross[1]).toBe(150);
  });

  it('ignores a crossing report while the side has not expired', () => {
    const s = createAfk(); advanceAfk(s, 0, true); advanceAfk(s, 10_000, true);
    expect(noteCross(s, 1, 50)).toBe(false);
    expect(s.cross[1]).toBeNull();
  });
});

describe('two peers: expiry settles once, with the same real score (AC-3, AC-5)', () => {
  const settled = (d: ReturnType<typeof duel>) => d.peers.map(p => p.app.session.online.terminal.outcome);

  it('does not end before 30 s and ends within 2 s after it, agreeing on score and winner', () => {
    const d = duel();
    for (const p of d.peers) p.app.session.match.sets = [0, 1];   // the idle host trails in sets
    d.runTo(29_900);
    expect(d.peers.map(p => p.app.session.online.phase)).toEqual(['playing', 'playing']);
    d.runTo(32_100);
    expect(d.peers.map(p => [p.app.session.online.phase, p.app.session.online.endReason])).toEqual([['ended', 'afk'], ['ended', 'afk']]);
    const [h, g] = settled(d);
    expect(h).toEqual(g);
    expect(h).toMatchObject({ kind: 'scored', winner: 1, basis: 'sets' });
    d.runTo(34_000);
    for (const p of d.peers) {
      expect(h!.evidence.score).toEqual(p.app.session.match.score);   // no scoring tick after the agreed cutoff
      expect(p.scored).toHaveLength(1);
    }
    expect(d.peers[0].scored[0]).toEqual(d.peers[1].scored[0]);
  });

  it('settles identically with skewed clock origins, duplicated and reordered messages; each outcome is consumed once', () => {
    const d = duel(5, [800_000, 2_000], 1);
    for (const p of d.peers) { p.app.session.match.sets = [0, 1]; }
    d.runTo(33_000);
    const [h, g] = settled(d);
    expect(h).not.toBeNull();
    expect(h).toEqual(g);
    d.runTo(36_000);
    expect(d.peers.map(p => p.scored.length)).toEqual([1, 1]);
  });

  it('both idle (simultaneous expiry): won sets still decide; the same winner on both sides', () => {
    const d = duel();
    for (const p of d.peers) { p.busy.on = false; p.app.session.match.sets = [1, 0]; }
    d.runTo(32_100);
    expect(settled(d).map(o => o && o.kind === 'scored' ? o.winner : null)).toEqual([0, 0]);
    expect(d.peers.map(p => p.scored.length)).toEqual([1, 1]);
  });

  it('both idle with whatever score the play produced: both peers reach decideAfk of that evidence', () => {
    const d = duel(9);
    for (const p of d.peers) p.busy.on = false;
    d.runTo(32_100);
    const [h, g] = settled(d);
    expect(h).not.toBeNull();
    expect(h).toEqual(g);
    expect(h).toEqual(decideAfk(h!.id, h!.evidence, [AFK_EXPIRE_MS, AFK_EXPIRE_MS]));
    expect(d.peers.map(p => p.scored.length)).toEqual(h!.kind === 'scored' ? [1, 1] : [0, 0]);
  });

  it('a natural match win while the warning is up (AC-8): the natural result stands, the AFK path is cancelled, nothing AFK is paid', () => {
    const d = duel();
    d.runTo(29_500);   // the idle host is warned and its 30 s are about to run out
    let guard = 0;
    while (d.peers.some(p => p.app.session.match.phase !== 'play') && guard++ < 600) d.runTo(d.clock.ms + FRAME_MS);
    for (const p of d.peers) { p.app.session.match.sets = [1, 1]; p.app.session.match.score = [9, 0]; }   // the next host point wins the match
    guard = 0;
    while (!d.peers[0].app.session.online.afkRun && guard++ < 600) d.runTo(d.clock.ms + FRAME_MS);
    expect(d.peers[0].app.session.online.afkRun).not.toBeNull();   // the AFK settlement is open ...
    for (const p of d.peers) Object.assign(p.app.session.match.ball, { x: 600, y: 470, vx: 0, vy: 6 });   // ... when the ball drops on the guest's floor
    d.runTo(60_000);
    for (const p of d.peers) {
      const o = p.app.session.online;
      expect([o.phase, o.endReason, p.app.session.match.phase]).toEqual(['ended', 'over', 'over']);
      expect(o.afkRun).toBeNull();
      expect(o.afkEnd).toBeNull();
      expect(o.terminal.outcome).toBeNull();
      expect(o.terminal.pending).toBeNull();
      expect(p.scored).toHaveLength(0);
      expect(p.over).toEqual([0]);   // the normal result, once
    }
  });

  it('activity first generated after the deadline cannot cancel the expiry, even while the cutoff is negotiated', () => {
    const d = duel();
    for (const p of d.peers) p.app.session.match.sets = [0, 1];
    d.runTo(30_100);
    d.peers[0].busy.on = true;
    d.runTo(33_000);
    expect(settled(d).map(o => o?.kind)).toEqual(['scored', 'scored']);
  });

  it('meaningful input shortly before the deadline restarts the clock: no settlement', () => {
    const d = duel();
    d.runTo(29_500);
    d.peers[0].busy.on = true;
    d.runTo(36_000);
    expect(d.peers.map(p => p.app.session.online.phase)).toEqual(['playing', 'playing']);
    expect(settled(d)).toEqual([null, null]);
  });

  it('a pause before expiry holds the AFK clock: nothing settles while paused', () => {
    const d = duel();
    d.runTo(10_000);
    d.peers[0].app.session.online.control?.change('menu');
    d.runTo(60_000);
    expect(settled(d)).toEqual([null, null]);
  });

  it('a pause after the warning freezes the countdown on both sides and it resumes where it stood', () => {
    const d = duel();
    for (const p of d.peers) p.app.session.match.sets = [0, 1];
    d.runTo(16_000);
    d.peers[0].app.session.online.control?.change('menu');   // the idle side itself pauses
    d.runTo(22_000);
    const frozen = d.peers.map(p => p.app.session.online.afkState.elapsed[0]);
    d.runTo(28_000);
    expect(d.peers.map(p => p.app.session.online.afkState.elapsed[0])).toEqual(frozen);
    d.peers[0].app.session.online.control?.change(null);
    d.runTo(33_500);   // 17.5 s of play after the warning at 16 s would already be past 30 s if the pause had counted
    expect(d.peers.map(p => p.app.session.online.phase)).toEqual(['playing', 'playing']);
    d.runTo(60_000);
    expect(d.peers.map(p => [p.app.session.online.phase, p.app.session.online.endReason])).toEqual([['ended', 'afk'], ['ended', 'afk']]);
    expect(d.peers.map(p => p.scored.length)).toEqual([1, 1]);
  });

  it('the active side pausing while the other is warned: no AFK result, no cross tick, the warning survives and resumes with its elapsed time', () => {
    const d = duel();
    for (const p of d.peers) p.app.session.match.sets = [0, 1];
    d.runTo(20_000);   // host is idle and warned, the guest plays
    expect(d.peers.map(p => view(p).map(v => v.warning))).toEqual([[true, false], [true, false]]);
    d.peers[1].app.session.online.control?.change('menu');
    d.runTo(21_000);
    const elapsed = d.peers.map(p => p.app.session.online.afkState.elapsed[0]);
    d.runTo(48_000);   // 27 s of pause: past the 30 s mark from the warning, within the pause account
    for (const p of d.peers) {
      const o = p.app.session.online;
      expect(o.afkState.elapsed[0]).toBe(elapsed[d.peers.indexOf(p)]);
      expect(o.afkState.cross[0]).toBeNull();
      expect(o.afkRun).toBeNull();
      expect(o.terminal.outcome).toBeNull();
      expect(p.scored).toHaveLength(0);
    }
    expect(d.peers.map(p => view(p)[0].warning)).toEqual([true, true]);
    d.peers[1].app.session.online.control?.change(null);
    d.runTo(49_000);
    expect(d.peers.map(p => [p.app.session.online.phase, view(p)[0].warning])).toEqual([['playing', true], ['playing', true]]);
    expect(d.peers.map(p => p.app.session.online.afkState.elapsed[0] - elapsed[d.peers.indexOf(p)] < 1_100)).toEqual([true, true]);
    d.runTo(80_000);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['afk', 'afk']);
    expect(d.peers.map(p => p.scored.length)).toEqual([1, 1]);
  });

  it('a frame gap over AFK_MAX_STEP_MS (hidden tab) is not counted as inactivity', () => {
    const d = duel();
    for (const p of d.peers) p.busy.on = false;
    d.runTo(5_000);
    const before = d.peers.map(p => p.app.session.online.afkState.elapsed[0]);
    d.clock.ms += 3 * AFK_MAX_STEP_MS;   // the tab slept: the next frame sees a clock that jumped
    d.runTo(d.clock.ms + 2 * FRAME_MS);
    const after = d.peers.map(p => p.app.session.online.afkState.elapsed[0]);
    for (const i of [0, 1]) {
      expect(after[i]).toBeGreaterThan(before[i]);   // the frames after the gap count again
      expect(after[i] - before[i]).toBeLessThan(AFK_MAX_STEP_MS);   // the gap itself does not
    }
  });

  it('an input stall on an open link suspends the clock; the delayed frames reconcile on recovery', () => {
    const d = duel();
    d.runTo(5_000);
    d.cut.on = true;
    d.runTo(25_000);   // 20 s in which no evidence at all can arrive
    expect(d.peers.map(p => view(p).map(v => v.warning))).toEqual([[false, false], [false, false]]);
    d.release();
    d.runTo(33_000);
    expect(d.peers.map(p => p.app.session.online.phase)).toEqual(['playing', 'playing']);
    d.runTo(80_000);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['afk', 'afk']);
    expect(d.peers.map(p => p.scored.length)).toEqual([1, 1]);
  });

  it('a commit lost with the link is replayed on the new link: one identical outcome and one credit per peer', () => {
    const d = duel();
    for (const p of d.peers) p.app.session.match.sets = [0, 1];
    const hostEnd = d.link.ends[0], rawSend = hostEnd.send.bind(hostEnd);
    let dropped = 0;
    hostEnd.send = msg => { if (msg.t === 'afk-commit') dropped++; else rawSend(msg); };   // the link dies under the commit
    d.runTo(34_000);
    const [host, guest] = d.peers;
    expect(dropped).toBeGreaterThan(0);
    expect(host.app.session.online.phase).toBe('ended');
    expect(guest.app.session.online.phase).not.toBe('ended');
    for (const p of d.peers) linkLost(p.app);
    expect(host.app.session.online.reconnectSince).not.toBeNull();
    const fresh = fakeLink({ seed: 7, minLatency: 1, maxLatency: 3 });
    d.clock.ms += 1_000;
    for (const side of [0, 1] as const) linkRestored(d.peers[side].app, fresh.ends[side]);
    for (let n = 0; n < 600; n++) { d.clock.ms += FRAME_MS; fresh.advance(); for (const p of d.peers) tickGame(p.app, p.deps); }
    expect(guest.app.session.online.phase).toBe('ended');
    expect(guest.app.session.online.terminal.outcome).toEqual(host.app.session.online.terminal.outcome);
    expect(host.scored).toHaveLength(1);
    expect(guest.scored).toHaveLength(1);
    expect(guest.scored[0]).toEqual(host.scored[0]);
  });

  it('a link lost while the cutoff is negotiated does not time the proposal out', () => {
    const d = duel();
    for (const p of d.peers) p.app.session.match.sets = [0, 1];
    d.runTo(30_100);
    const host = d.peers[0].app.session.online;
    expect(host.afkRun).not.toBeNull();
    linkLost(d.peers[0].app);
    d.runTo(37_000);
    expect(host.afkRun).not.toBeNull();
    expect(host.phase).toBe('reconnecting');
  });
});
