import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createHud } from '../../../src/game/hud-state';
import { onlineMatch } from '../../../src/game/online-match';
import { afkCutoffLimit, AFK_EXPIRE_MS, AFK_SETTLE_MS, AFK_MAX_STEP_MS, AFK_WARN_MS, AFK_STALL_MS, noteProgress, advanceAfk, adoptAfk, afkSide, createAfk, noteCross, observeActivity, takeSnapshot } from '../../../src/game/online-afk';
import { createOnlineTerminal, decideAfk, type AfkOutcome, type OnlineEvent } from '../../../src/game/online-terminal';
import { afkStep, createAfkProtocol, type AfkEffect, type AfkEvent, type AfkProtocol } from '../../../src/game/afk-machine';
import { nameOf, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { HandshakeResult } from '../../../src/net/handshake';
import { QUIET_TICKS } from '../../../src/net/input-batch';
import { type AfkEvidence, type AfkSettleWire, type Cosmetics, type NetMsg } from '../../../src/net/protocol';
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

const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const HS: HandshakeResult = { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };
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
    const app = createAppState({ createFxState, rng: seededRng(side + 1) });
    const scored: AfkOutcome[] = [], over: Side[] = [];
    const sinks = {
      hud: createHud(), faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5, lost: () => false,
      blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i),
      onGameOver: (w: Side) => over.push(w), onMatchEnd: (e: OnlineEvent) => { if (e.kind === 'afk') scored.push(e.outcome); },
      hitSound() {}, wallSound() {}, netSound() {}, jumpSound() {}, landSound() {}, sandSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
      buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
    } as unknown as EffectSinks;
    const samples = { n: 0 }, busy = { on: side === 1 };
    const deps: TickDeps = { rng: seededRng(99), controls: () => { samples.n++; return [busy.on && samples.n % 40 < 20 ? RIGHT : IDLE, IDLE]; }, updateDecor() {}, sinks };
    onlineMatch(app).start({ result: HS, side, channel: link.ends[side], build: 'b', now: () => clock.ms + origins[side] });
    return { app, deps, samples, busy, scored, over };
  }) as [Peer, Peer];
  return {
    peers, clock, cut, release, link,
    runTo(ms: number) { while (clock.ms < ms) { clock.ms += FRAME_MS; link.advance(); for (const p of peers) tickGame(p.app, p.deps); } },
    ticks: (p: Peer) => p.app.session.online.runner?.ticks ?? 0,
  };
}
const view = (p: Peer) => onlineMatch(p.app).view().afk;
const afkEnd = (p: Peer) => onlineMatch(p.app).view().afkEnd ?? null;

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
  const settled = (d: ReturnType<typeof duel>) => d.peers.map(afkEnd);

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
      expect(h?.kind === 'scored' && h.score).toEqual(p.app.session.match.score);   // no scoring tick after the agreed cutoff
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
    const out = d.peers[0].app.session.online.terminal.outcome!;   // the reducer's own verdict for the same evidence
    expect(out).toEqual(decideAfk(out.id, out.evidence, [AFK_EXPIRE_MS, AFK_EXPIRE_MS]));
    expect(d.peers.map(p => p.scored.length)).toEqual(h!.kind === 'scored' ? [1, 1] : [0, 0]);
  });

  it('a natural match win while the warning is up (AC-8): the natural result stands, the AFK path is cancelled, nothing AFK is paid', () => {
    const d = duel();
    d.runTo(29_500);   // the idle host is warned and its 30 s are about to run out
    let guard = 0;
    while (d.peers.some(p => p.app.session.match.phase !== 'play') && guard++ < 600) d.runTo(d.clock.ms + FRAME_MS);
    for (const p of d.peers) { p.app.session.match.sets = [1, 1]; p.app.session.match.score = [9, 0]; }   // the next host point wins the match
    guard = 0;
    while (!d.peers[0].app.session.online.afkProtocol.run && guard++ < 600) d.runTo(d.clock.ms + FRAME_MS);
    expect(d.peers[0].app.session.online.afkProtocol.run).not.toBeNull();   // the AFK settlement is open ...
    guard = 0;   // the ball may only be moved while both sides have confirmed the same tick
    while (d.peers[0].app.session.online.runner!.confirmedTicks !== d.peers[1].app.session.online.runner!.confirmedTicks && guard++ < 60) d.runTo(d.clock.ms + FRAME_MS);
    for (const p of d.peers) Object.assign(p.app.session.match.ball, { x: 600, y: 470, vx: 0, vy: 6 });   // ... when the ball drops on the guest's floor
    d.runTo(60_000);
    for (const p of d.peers) {
      const o = p.app.session.online;
      expect([o.phase, o.endReason, p.app.session.match.phase]).toEqual(['ended', 'over', 'over']);
      expect(afkEnd(p)).toBeNull();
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
    const frozen = d.peers.map(p => view(p)[0].left);
    d.runTo(28_000);
    expect(d.peers.map(p => view(p)[0].left)).toEqual(frozen);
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
    const left = d.peers.map(p => view(p)[0].left);
    d.runTo(48_000);   // 27 s of pause: past the 30 s mark from the warning, within the pause account
    for (const p of d.peers) {
      expect(view(p)[0].left).toBe(left[d.peers.indexOf(p)]);
      expect(onlineMatch(p.app).view().phase).not.toBe('ended');
      expect(afkEnd(p)).toBeNull();
      expect(p.scored).toHaveLength(0);
    }
    expect(d.peers.map(p => view(p)[0].warning)).toEqual([true, true]);
    d.peers[1].app.session.online.control?.change(null);
    d.runTo(49_000);
    expect(d.peers.map(p => [p.app.session.online.phase, view(p)[0].warning])).toEqual([['playing', true], ['playing', true]]);
    expect(d.peers.map(p => left[d.peers.indexOf(p)] - view(p)[0].left <= 1)).toEqual([true, true]);
    d.runTo(80_000);
    expect(d.peers.map(p => p.app.session.online.endReason)).toEqual(['afk', 'afk']);
    expect(d.peers.map(p => p.scored.length)).toEqual([1, 1]);
  });

  it('a frame gap over AFK_MAX_STEP_MS (hidden tab) is not counted as inactivity', () => {
    const d = duel();
    for (const p of d.peers) p.busy.on = false;
    d.runTo(5_000);
    const before = d.peers.map(p => p.app.session.online.afkProtocol.clock.elapsed[0]);
    d.clock.ms += 3 * AFK_MAX_STEP_MS;   // the tab slept: the next frame sees a clock that jumped
    d.runTo(d.clock.ms + (QUIET_TICKS + 1) * FRAME_MS);   // confirmed ticks arrive in bundles
    const after = d.peers.map(p => p.app.session.online.afkProtocol.clock.elapsed[0]);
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
    for (const p of d.peers) onlineMatch(p.app).linkLost();
    expect(host.app.session.online.reconnectSince).not.toBeNull();
    const fresh = fakeLink({ seed: 7, minLatency: 1, maxLatency: 3 });
    d.clock.ms += 1_000;
    for (const side of [0, 1] as const) onlineMatch(d.peers[side].app).linkRestored(fresh.ends[side]);
    for (let n = 0; n < 600; n++) { d.clock.ms += FRAME_MS; fresh.advance(); for (const p of d.peers) tickGame(p.app, p.deps); }
    expect(guest.app.session.online.phase).toBe('ended');
    expect(afkEnd(guest)).not.toBeNull();
    expect(afkEnd(guest)).toEqual(afkEnd(host));
    expect(host.scored).toHaveLength(1);
    expect(guest.scored).toHaveLength(1);
    expect(guest.scored[0]).toEqual(host.scored[0]);
  });
});

describe('afkStep: the settlement without links (#2096)', () => {
  const M = 77, DELAY = 3, MAXP = 8;
  const EV: AfkEvidence = { sets: [0, 1], score: [3, 7], setScores: [[15, 9]] };
  const OTHER: AfkEvidence = { ...EV, score: [4, 7] };

  /** A step that writes into the state it was given throws. */
  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(deepFreeze); }
    return value;
  }
  /** One side's machine with a real terminal; `seed` shapes the fresh state, then only `step` moves it, running the terminal effects as `online-match.ts` does. */
  function side(s: Side, seed: (p: AfkProtocol) => void = () => {}) {
    const term = createOnlineTerminal();
    let state = createAfkProtocol();
    seed(state);
    const step = (ev: AfkEvent): AfkEffect[] => {
      const r = afkStep(deepFreeze(state), ev, { side: s, match: M, delay: DELAY, terminal: term });
      state = r.state;
      for (const fx of r.effects) {
        if (fx.k === 'begin') term.beginAfk(fx.epoch);
        else if (fx.k === 'cancel') term.cancelAfk();
        else if (fx.k === 'commit') term.commitAfk(fx.epoch, fx.outcome);
      }
      // The clock's view and snapshots are covered above; these tests read the settlement.
      return r.effects.filter(fx => fx.k !== 'view' && !(fx.k === 'send' && fx.msg.t === 'afk-state'));
    };
    return { term, step, get s() { return state; } };
  }
  const tick = (now: number, ticks: number, confirmed: number, o: Partial<Extract<AfkEvent, { t: 'tick' }>> = {}): AfkEvent => ({
    t: 'tick', now, live: true, playing: true, unpaused: true, offline: false, matchOver: false, naturalPending: false,
    runner: { ticks, confirmed }, evidence: () => EV, ...o,
  });
  type Bare = AfkSettleWire extends infer W ? W extends unknown ? Omit<W, 'match'> : never : never;
  const wire = (msg: Bare, ticks = 200, confirmed = 195): AfkEvent =>
    ({ t: 'wire', msg: { match: M, ...msg } as AfkSettleWire, now: 0, live: true, runner: { ticks, confirmed, maxPrediction: MAXP } });
  const prepare = (epoch: number, cutoff: number, deadlines: [number | null, number | null] = [30_000, null]) =>
    ({ t: 'afk-prepare', epoch, cutoff, deadlines }) as const;
  const cancel = (epoch: number) => ({ k: 'send', msg: { t: 'afk-cancel', match: M, epoch } });

  /** A host whose side 0 ran out at tick 100; its first tick at tick 200 proposes epoch 1 with cutoff 215. */
  function proposingHost() {
    const h = side(0, p => Object.assign(p.clock, { elapsed: [AFK_EXPIRE_MS, 0], deadline: [30_000, null], cross: [100, null], lastNow: 0 }));
    const first = h.step(tick(0, 200, 150));
    return { h, first };
  }
  /** A guest whose own clock saw side 0 run out at tick 100 and stay idle. */
  const idleGuest = () => side(1, p => Object.assign(p.own, { elapsed: [AFK_EXPIRE_MS, 0], cross: [100, null] }));
  /** Both sides at the cutoff with this evidence from the guest: the host's tick there decides. */
  function hostAtCutoff(theirs: AfkEvidence) {
    const { h } = proposingHost();
    h.step(wire({ t: 'afk-evidence', epoch: 1, evidence: theirs }));
    return { h, fx: h.step(tick(32, 220, 215)) };
  }
  /** A guest that accepted epoch 1 (cutoff 210) and read EV there. */
  function guestAtCutoff() {
    const g = idleGuest();
    g.step(wire(prepare(1, 210)));
    expect(g.step(tick(32, 212, 210))).toEqual([{ k: 'send', msg: { t: 'afk-evidence', match: M, epoch: 1, evidence: EV } }]);
    return g;
  }

  it('host proposes once the crossing is confirmed: begin, then afk-prepare with a cutoff past delay and margin', () => {
    const { h, first } = proposingHost();
    expect(first).toEqual([{ k: 'begin', epoch: 1 }, { k: 'send', msg: { t: 'afk-prepare', match: M, epoch: 1, cutoff: 200 + DELAY + 12, deadlines: [30_000, null] } }]);
    expect(h.s.run).toMatchObject({ epoch: 1, cutoff: 215 });
    expect(h.term.pending).toBe(1);
  });

  it('cutoff limit: the guest accepts the latest honest cutoff and refuses one tick more, and one already passed', () => {
    const limit = afkCutoffLimit(200, DELAY, MAXP);
    const late = idleGuest();
    expect(late.step(wire(prepare(1, limit + 1)))).toEqual([]);
    const passed = idleGuest();
    expect(passed.step(wire(prepare(1, 190)))).toEqual([]);
    for (const g of [late, passed]) expect(g.s.run).toBeNull();
    const ok = idleGuest();
    expect(ok.step(wire(prepare(1, limit)))).toEqual([{ k: 'begin', epoch: 1 }]);
    expect(ok.s.run).toMatchObject({ epoch: 1, cutoff: limit });
  });

  it('guest refusal: a claim its own clock does not support opens nothing', () => {
    const playedOn = side(1, p => Object.assign(p.own, { elapsed: [AFK_EXPIRE_MS, 0], cross: [100, null], lastActive: [120, null] }));   // moved after its crossing
    const early = side(1, p => { p.own.elapsed = [AFK_EXPIRE_MS - 3_001, 0]; });   // outside the peers' clock slack
    const nobody = idleGuest();
    expect(playedOn.step(wire(prepare(1, 210)))).toEqual([]);
    expect(early.step(wire(prepare(1, 210)))).toEqual([]);
    expect(nobody.step(wire(prepare(1, 210, [null, null])))).toEqual([]);
    for (const g of [playedOn, early, nobody]) { expect(g.s.run).toBeNull(); expect(g.term.pending).toBeNull(); }
  });

  it('epoch race: a late older proposal or cancel cannot touch the newer run', () => {
    const g = idleGuest();
    g.step(wire(prepare(2, 210)));
    expect(g.step(wire(prepare(1, 210)))).toEqual([]);   // the terminal has seen epoch 2
    expect(g.step(wire({ t: 'afk-cancel', epoch: 1 }))).toEqual([]);
    expect(g.s.run?.epoch).toBe(2);
    expect(g.step(wire({ t: 'afk-cancel', epoch: 2 }))).toEqual([{ k: 'cancel' }]);
    expect(g.s.run).toBeNull();
  });

  it('a natural result reached while a run is open comes first: the host cancels it', () => {
    const { h } = proposingHost();
    expect(h.step(tick(16, 201, 160, { naturalPending: true }))).toEqual([cancel(1), { k: 'cancel' }]);
    expect(h.s.run).toBeNull();
  });

  it('evidence mismatch: the host cancels and ends in a desync at the cutoff; the guest ends without sending', () => {
    const { h, fx } = hostAtCutoff(OTHER);
    expect(fx).toEqual([cancel(1), { k: 'cancel' }, { k: 'desync', tick: 215 }]);
    expect(h.s.run).toBeNull();
    const g = guestAtCutoff();
    expect(g.step(wire({ t: 'afk-commit', epoch: 1, evidence: OTHER }))).toEqual([{ k: 'cancel' }, { k: 'desync', tick: 210 }]);
    expect(g.term.closed).toBe(false);
  });

  it('equal evidence commits on both sides with the same outcome', () => {
    const outcome = decideAfk(`${M}:1`, EV, [30_000, null]);
    const { h, fx } = hostAtCutoff(EV);
    expect(fx).toEqual([{ k: 'commit', epoch: 1, outcome }, { k: 'send', msg: { t: 'afk-commit', match: M, epoch: 1, evidence: EV } }]);
    expect(h.term.outcome).toEqual(outcome);
    expect(guestAtCutoff().step(wire({ t: 'afk-commit', epoch: 1, evidence: EV }))).toEqual([{ k: 'commit', epoch: 1, outcome }]);
  });

  it('lost commit replay: evidence arriving after the commit gets the commit again, and nothing commits twice', () => {
    const { h } = hostAtCutoff(EV);
    expect(h.step(wire({ t: 'afk-evidence', epoch: 1, evidence: EV }))).toEqual([{ k: 'send', msg: { t: 'afk-commit', match: M, epoch: 1, evidence: EV } }]);
    expect(h.step(wire({ t: 'afk-evidence', epoch: 2, evidence: EV }))).toEqual([]);
  });

  it('a proposal times out after AFK_SETTLE_MS online, but not while the link is lost', () => {
    const { h } = proposingHost();
    h.step(tick(AFK_SETTLE_MS + 500, 205, 160, { offline: true, playing: false }));   // offline: the proposal's time stands still
    expect(h.s.run?.at).toBe(AFK_SETTLE_MS + 500);
    h.step(tick(AFK_SETTLE_MS + 600, 206, 161));
    expect(h.s.run?.epoch).toBe(1);
    expect(h.step(tick(2 * AFK_SETTLE_MS + 600, 207, 162))).toContainEqual(cancel(1));
    expect(h.s.run).toBeNull();
  });

  it('afkStep leaves the given state untouched', () => {
    const { h } = proposingHost();
    const given = h.s, before = structuredClone(given);
    const env = { side: 0 as const, match: M, delay: DELAY, terminal: h.term };
    afkStep(given, tick(5_000, 300, 299), env);
    afkStep(given, { t: 'inputs', tick: 300, pair: [RIGHT, RIGHT] }, env);
    expect(given).toEqual(before);
  });

  it('makes no deep copy on a tick or on confirmed inputs (#2896)', () => {
    const { h } = proposingHost();
    const clone = vi.spyOn(globalThis, 'structuredClone');
    try {
      h.step(tick(5_000, 300, 299));
      h.step({ t: 'inputs', tick: 300, pair: [RIGHT, RIGHT] });
      expect(clone).not.toHaveBeenCalled();
    } finally { clone.mockRestore(); }
  });
});
