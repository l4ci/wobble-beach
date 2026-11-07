import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createHud } from '../../../src/game/hud-state';
import { startOnline } from '../../../src/game/online';
import { AFK_EXPIRE_MS, AFK_WARN_MS, advanceAfk, adoptAfk, afkSide, createAfk, observeActivity, takeSnapshot } from '../../../src/game/online-afk';
import { nameOf, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { HandshakeResult } from '../../../src/net/handshake';
import { parseAfkWire, type Cosmetics } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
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

interface Peer { app: AppState; deps: TickDeps; samples: { n: number }; busy: { on: boolean } }
function duel(seed = 3, origins: [number, number] = [0, 0]) {
  const clock = { ms: 0 };
  const link = fakeLink({ seed, minLatency: 1, maxLatency: 3 });
  const peers = ([0, 1] as const).map(side => {
    const app = createAppState({ rng: seededRng(side + 1), ballStyleCount: 14 });
    const sinks = {
      hud: createHud(), faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5,
      blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i),
      onOnlineForfeit() {}, onGameOver() {},
      hitSound() {}, wallSound() {}, netSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
      buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
    } as unknown as EffectSinks;
    const samples = { n: 0 }, busy = { on: side === 1 };
    const deps: TickDeps = { rng: seededRng(99), controls: () => { samples.n++; return [busy.on && samples.n % 40 < 20 ? RIGHT : IDLE, IDLE]; }, updateDecor() {}, sinks };
    startOnline(app, { result: HS, side, channel: link.ends[side], build: 'b', now: () => clock.ms + origins[side] });
    return { app, deps, samples, busy };
  }) as [Peer, Peer];
  return {
    peers, clock,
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

