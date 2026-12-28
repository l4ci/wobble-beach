/** Playtest moves (#2982): crouch, spike and dive. */
import { describe, expect, it } from 'vitest';
import { GROUND, NET_X, W } from '../../../src/config/constants';
import { MOVES_V1 } from '../../../src/config/moves';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState, resetPositions, restartMatch, stepMatch } from '../../../src/sim/match';
import { MOVES } from '../../../src/sim/moves';
import { installMoves, movesOf } from '../../../src/sim/moves-port';
import { configFromRules } from '../../../src/sim/replay';
import { copyMatch, resetMatchInPlace, restoreMatch, snapshotMatch } from '../../../src/sim/snapshot';
import { seededRng } from '../../../src/sim/rng';
import type { SimEvent } from '../../../src/sim/events';
import type { InputFrame, MatchConfig, MatchState } from '../../../src/sim/types';
import { IDLE, config, fresh } from './modifier-support';

installMoves(MOVES);
const cfgOf = (on = true): MatchConfig => ({ ...config(), isBot: [false, false], ...(on ? { moves: MOVES } : {}) });
/** `fresh()` with the move state every match with the moves starts with. */
const ready = (): MatchState => { const m = fresh(); m.blobs.forEach(MOVES.reset); return m; };
const speedOf = (m: MatchState): number => Math.hypot(m.ball.vx, m.ball.vy);
const crouch: InputFrame = { ...IDLE, crouch: true };
function run(m: MatchState, cfg: MatchConfig, n: number, inp: (i: number) => InputFrame, each?: (e: SimEvent[], i: number) => unknown): void {
  const rng = seededRng(1);
  for (let i = 0; i < n; i++) { const e = stepMatch(m, cfg, [inp(i), IDLE], rng); if (each?.(e, i)) return; }
}
/** Drops the ball on wobble 0 and returns the ball speed right after the first contact. */
function dropped(on: boolean, inp: InputFrame): number {
  const m = ready(); m.ball.x = 205; m.ball.y = 250; m.blobs[0].x = 200;
  let v = 0;
  run(m, cfgOf(on), 200, () => inp, e => { if (e.some(x => x.kind === 'hit')) { v = speedOf(m); return true; } return false; });
  return v;
}
const dirs = (a: number): InputFrame => ({ ...IDLE, left: a < 0, right: a > 0 });
/** Crouch down at tick 6 as the second press of a double press: the input layer marks that tick as a dive. */
const tap2 = (a: number) => (i: number): InputFrame => ({ ...dirs(a), ...(i < 3 || (i >= 6 && i < 9) ? { crouch: true } : {}), ...(i === 6 ? { dive: true } : {}) });

describe('crouch', () => {
  it('halves the speed of a ball that touches it, on the ground', () => {
    const usual = dropped(false, IDLE);
    expect(dropped(true, IDLE)).toBeCloseTo(usual, 6);
    expect(dropped(true, crouch) / usual).toBeCloseTo(0.5, 1);
  });
  it('is flatter for the ball: the contact is much lower', () => {
    const at = (inp: InputFrame): number => { const m = ready(); m.ball.x = 200; m.ball.y = 250; let y = 0; run(m, cfgOf(), 200, () => inp, e => { const h = e.find(x => x.kind === 'hit'); if (h && 'y' in h) { y = h.y; return true; } return false; }); return y; };
    expect(at(crouch) - at(IDLE)).toBeGreaterThan(35);
  });
  it('halves the speed in the air as well and never carries the ball', () => {
    const m = ready(); m.ball.x = 200; m.ball.y = 200; m.blobs[0].x = 195;
    let hits = 0, v = 0;
    run(m, cfgOf(), 60, i => ({ ...crouch, jump: true, jumpPressed: i === 0 }), e => { if (e.some(x => x.kind === 'hit') && hits++ === 0) v = speedOf(m); });
    expect(hits).toBe(1); expect(v).toBeGreaterThan(5); expect(v).toBeLessThan(18);
  });
  it('runs slower on the ground', () => {
    const go = (c: boolean): number => { const m = ready(); m.ball.x = 700; m.ball.y = 60; m.blobs[0].x = 100; run(m, cfgOf(), 20, () => ({ ...dirs(1), crouch: c })); return m.blobs[0].x - 100; };
    expect(go(true) / go(false)).toBeCloseTo(0.5, 2);
  });
});

/** Jumps under a ball and presses jump again `lead` ticks before (or, negative, after) the contact. Returns the ball after it. */
function spikeAt(lead: number | null): { vx: number; vy: number; v: number; touches: number; at: number } {
  const start = (): MatchState => { const m = ready(); m.ball.x = 250; m.ball.y = 120; m.blobs[0].x = 230; return m; };
  const inp = (at: number) => (i: number): InputFrame => ({ ...IDLE, jump: i < 200 && i !== at - 1, jumpPressed: i === 0 || i === at });
  const contact = (at: number): number => { const m = start(); let t = -1; run(m, cfgOf(), 90, inp(at), (e, i) => { if (e.some(x => x.kind === 'hit')) { t = i; return true; } return false; }); return t; };
  const base = contact(-99), at = lead === null ? -99 : base - lead, m = start();
  let done = -1, touches = 0;
  run(m, cfgOf(), 90, inp(at), (e, i) => { if (e.some(x => x.kind === 'hit')) { touches++; if (done < 0) done = i; } return done >= 0 && i >= done + 8; });
  return { vx: m.ball.vx, vy: m.ball.vy, v: speedOf(m), touches, at: base };
}
describe('spike', () => {
  it('a press shortly before the contact is hard, flat and towards the other side', () => {
    const plain = spikeAt(null), good = spikeAt(4);
    expect(good.v).toBeGreaterThan(plain.v * 1.3); expect(good.vx).toBeGreaterThan(18);
    expect(Math.abs(good.vy)).toBeLessThan(good.vx * 0.6); expect(good.touches).toBe(1);
  });
  it('a press up to three ticks late still counts, without a second touch', () => {
    const late = spikeAt(-2); expect(late.vx).toBeGreaterThan(18); expect(late.touches).toBe(1);
  });
  it('a press too early is weak', () => {
    const early = spikeAt(10); expect(early.at).toBeGreaterThan(18);
    expect(early.v).toBeLessThan(spikeAt(null).v * 0.85);
  });
  it('holding jump jumps exactly as high as today', () => {
    const top = (on: boolean): number => { const m = ready(); m.ball.x = 700; m.ball.y = 60; let y = GROUND; run(m, cfgOf(on), 60, i => ({ ...IDLE, jump: true, jumpPressed: i === 0 }), () => { y = Math.min(y, m.blobs[0].y); }); return y; };
    expect(top(true)).toBe(top(false));
  });
});

describe('spike cooldown and air time', () => {
  /** Jumps on every landing and presses again 10 ticks after each take-off, with no ball near; returns the ticks of the tries. */
  function tries(n: number, at = 10): number[] {
    const m = ready(), cfg = cfgOf(), rng = seededRng(1), out: number[] = []; let air = 0;
    for (let i = 0; i < n; i++) {
      m.ball.x = 700; m.ball.y = 60; m.ball.vy = 0; m.blobs[1].x = 500;
      air = m.blobs[0].onGround ? 0 : air + 1;
      if (stepMatch(m, cfg, [{ ...IDLE, jumpPressed: air === 0 || air === at }, IDLE], rng).some(e => e.kind === 'move' && e.move === 'swing')) out.push(i);
    }
    return out;
  }
  it('a try starts it, and no try happens before it ran out', () => {
    const t = tries(400);
    expect(t.length).toBeGreaterThan(1);
    for (let i = 1; i < t.length; i++) expect(t[i]! - t[i - 1]!).toBeGreaterThanOrEqual(MOVES_V1.spikeCooldown);
  });
  it('a press before the minimum air time is no try and costs nothing', () => {
    expect(tries(40, 7)).toEqual([]);
    expect(tries(40, 8)).toHaveLength(1);
  });
  it('shows the rest while it runs and starts fresh with the next rally', () => {
    const m = ready(), cfg = cfgOf(), rng = seededRng(1); m.ball.x = 700; m.ball.y = 60;
    for (let i = 0; i < 14; i++) stepMatch(m, cfg, [{ ...IDLE, jumpPressed: i === 0 || i === 10 }, IDLE], rng);
    expect(m.blobs[0].mv!.cool).toBeGreaterThan(170); expect(m.blobs[0].cos.cool).toBeGreaterThan(0.9);
    resetPositions(m, cfg, rng);
    expect(m.blobs[0].mv!.cool).toBe(0); expect(m.blobs[0].cos.cool).toBe(0);
  });
});

describe('dive', () => {
  const dive = (a: number, from: number, after: (i: number) => InputFrame = () => IDLE, n = 45): MatchState => {
    const m = ready(); m.ball.x = 700; m.ball.y = -2000; m.blobs[0].x = from;
    run(m, cfgOf(), n, i => i < 9 ? tap2(a)(i) : after(i)); return m;
  };
  it('slides the set length in both directions', () => {
    for (const a of [-1, 1]) {
      const from = a > 0 ? 60 : 340, m = dive(a, from), before = dive(a, from, () => IDLE, 6).blobs[0].x;
      expect(Math.abs(m.blobs[0].x - before)).toBeCloseTo(MOVES_V1.diveLength, 0);
    }
  });
  it('cannot act during the recovery, and can after it', () => {
    const jump = (): InputFrame => ({ ...IDLE, jump: true });
    // slide starts at tick 6 and lasts 20 ticks, then 30 ticks of recovery
    expect(dive(1, 60, jump, 55).blobs[0].onGround).toBe(true);
    expect(dive(1, 60, jump, 58).blobs[0].onGround).toBe(false);
  });
  it('needs a direction and the ground', () => {
    const go = (inp: (i: number) => InputFrame): string[] => { const m = ready(), kinds: string[] = []; m.ball.x = 700; m.ball.y = -2000; m.blobs[0].x = 60; run(m, cfgOf(), 30, inp, e => { for (const x of e) if (x.kind === 'move') kinds.push(x.move); return false; }); return kinds; };
    expect(go(tap2(1)).filter(k => k === 'dive')).toHaveLength(1);
    expect(go(tap2(0))).not.toContain('dive');
    expect(go(i => i === 0 ? { ...IDLE, jump: true, jumpPressed: true } : tap2(1)(i))).not.toContain('dive');
  });
  it('lifts a ball just above the ground', () => {
    const m = ready(); m.ball.x = 290; m.ball.y = 380; m.ball.vy = 3; m.blobs[0].x = 100;
    let up = 0; run(m, cfgOf(), 60, tap2(1), e => { if (e.some(x => x.kind === 'hit')) { up = -m.ball.vy; return true; } return false; });
    expect(up).toBeGreaterThan(11);
  });
});

/** Two people press everything at random. */
function fuzz(seed: number, ticks: number): { sum: number; worst: number; double: number; out: number; kinds: Set<string> } {
  const cfg = cfgOf(), m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['A', 'B']), rng = seededRng(seed), keys = seededRng(seed + 7);
  restartMatch(m, cfg, rng);
  const hold = [IDLE, IDLE] as [InputFrame, InputFrame], last = [-99, -99], stuck = [0, 0], kinds = new Set<string>();
  let worst = 0, double = 0, out = 0, sum = 0;
  for (let t = 0; t < ticks; t++) {
    if (m.phase === 'over') restartMatch(m, cfg, rng);
    for (const i of [0, 1] as const) {
      const was = hold[i], r = keys.next(), toBall = m.ball.x - m.blobs[i].x;
      const jump = keys.next() < 0.12 ? !was.jump : was.jump, c = keys.next() < 0.12 ? !was.crouch : !!was.crouch;
      const { left, right } = r < 0.2 ? { left: toBall < 0, right: toBall > 0 } : was;
      hold[i] = { ...IDLE, left, right, jump, jumpPressed: jump && !was.jump, ...(c ? { crouch: true } : {}), ...(c && !was.crouch && keys.next() < 0.4 ? { dive: true } : {}) };
    }
    for (const e of stepMatch(m, cfg, hold, rng)) {
      if (e.kind === 'move') kinds.add(e.move);
      if (e.kind === 'hit') { if (m.frame - last[e.idx] < 8) double++; last[e.idx] = m.frame; }
    }
    for (const i of [0, 1] as const) {
      const b = m.blobs[i];
      if (!(i === 0 ? b.x >= 31 && b.x <= NET_X - 38 : b.x >= NET_X + 38 && b.x <= W - 31) || b.y > GROUND) out++;
      stuck[i] = m.phase === 'play' && m.hitStop === 0 && Math.hypot(m.ball.x - b.x, m.ball.y - (b.y - 25)) < 40 ? stuck[i] + 1 : 0;
      worst = Math.max(worst, stuck[i]);
    }
    if (!Number.isFinite(m.ball.x + m.ball.y + m.ball.vx + m.ball.vy) || Math.abs(m.ball.vx) > 40) out++;
    sum = (sum * 31 + checksumMatch(m)) >>> 0;
  }
  return { sum, worst, double, out, kinds };
}
describe('all moves together', () => {
  it('random play: nobody leaves the side, no ball is held, no double touch, every move happens', () => {
    for (const seed of [1, 2, 3]) {
      const r = fuzz(seed, 40_000);
      expect({ out: r.out, double: r.double }).toEqual({ out: 0, double: 0 });
      expect(r.worst).toBeLessThan(12);
      expect([...r.kinds].sort()).toEqual(['dive', 'down', 'save', 'slide', 'soft', 'spike', 'swing', 'weak']);
    }
  }, 60_000);
  it('the same input gives the same match', () => { expect(fuzz(5, 8000).sum).toBe(fuzz(5, 8000).sum); });
  it('a snapshot copy plays on exactly like the match itself', () => {
    const cfg = cfgOf(), a = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['A', 'B']), b = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['A', 'B']), ra = seededRng(4), rb = seededRng(4);
    restartMatch(a, cfg, ra); restartMatch(b, cfg, rb);
    const inp = (i: number): InputFrame => ({ ...tap2(i % 80 < 40 ? 1 : -1)(i % 40), jumpPressed: i % 50 === 20 || i % 50 === 30, jump: i % 50 >= 20 });
    for (let i = 0; i < 900; i++) {
      stepMatch(a, cfg, [inp(i), inp(i + 13)], ra);
      if (i === 700) { copyMatch(b, a); rb.seek(ra.state()); } else if (i > 700) { stepMatch(b, cfg, [inp(i), inp(i + 13)], rb); expect(checksumMatch(b)).toBe(checksumMatch(a)); }
    }
  });
});

describe('only a playtest has the moves', () => {
  const rules = { mode: 'bot', turbo: false, setsMode: 1, custom: { ...config() } } as unknown as Parameters<typeof configFromRules>[0];
  it('the rules carry the version, and an unknown one is refused instead of played wrongly', () => {
    expect(configFromRules({ ...rules, moves: 1 }).moves?.n).toBe(MOVES.n);
    expect(configFromRules(rules)).not.toHaveProperty('moves');
    expect(() => movesOf(2 as unknown as 1)).toThrow();
  });
  it('a match after a playtest starts without any move state', () => {
    const m = ready(); run(m, cfgOf(), 30, tap2(1));
    expect(m.blobs[0].mv!.low + m.blobs[0].mv!.long).toBeGreaterThan(0);
    resetMatchInPlace(m);
    expect(m.blobs[0]).not.toHaveProperty('mv'); expect(m.blobs[0].cos).not.toHaveProperty('low');
  });
});

describe('a dive asked for just before landing (#2975)', () => {
  /** Lands the wobble from `height` px and asks for a dive in tick `at`. Returns the ticks from the wish to the slide, or null. */
  function late(height: number, at: number): number | null {
    const m = ready(), b = m.blobs[0]; b.x = 200; b.y -= height; b.vy = 6; b.onGround = false;
    let slid: number | null = null;
    run(m, cfgOf(), 60, i => ({ ...dirs(1), ...(i >= at ? { crouch: true } : {}), ...(i === at ? { dive: true } : {}) }),
      (e, i) => { if (e.some(x => x.kind === 'move' && x.move === 'dive')) { slid = i - at; return true; } return false; });
    return slid;
  }
  it('starts with the landing', () => {
    const wait = late(40, 1);
    expect(wait).not.toBeNull();
    expect(wait).toBeGreaterThan(0);
  });
  it('is forgotten when the wobble is still high', () => { expect(late(260, 1)).toBeNull(); });
});

it('a late spike counts its hit once, also when the contact alone was a smash (#2982)', () => {
  for (const contact of [0, 1]) {
    const m = ready(), cfg = cfgOf(), b = m.blobs[0], ball = m.ball;
    ball.x = b.x + 30; ball.y = b.y - 90; ball.vx = 12; ball.vy = 4;
    MOVES.hit(m, 0, cfg, 1, 0.6, -0.8, []);
    m.stats.smashes[0] += contact; b.cd = 8; ball.lastHitBy = 0; b.mv!.late = 1;
    MOVES.passes(m, 0, cfg, 1, []);
    expect(m.stats.smashes[0], `contact ${contact}`).toBe(1);
  }
});

it('no state of the moves stays behind in a match without them (#2982)', () => {
  const played = (): MatchState => { const m = ready(); run(m, cfgOf(), 20, () => crouch); Object.assign(m.blobs[0].cos, { low: 1, long: 0.5, cool: 0.5 }); return m; };
  const plain = fresh(), sum = checksumMatch(plain);
  const copied = played(); copyMatch(copied, plain); expect(checksumMatch(copied)).toBe(sum);
  const restored = played(); restoreMatch(restored, snapshotMatch(plain)); expect(checksumMatch(restored)).toBe(sum);
  const served = played(); resetPositions(served, cfgOf(false), seededRng(1));
  for (const m of [copied, restored, served]) for (const b of m.blobs) { expect(b.mv).toBeUndefined(); expect([b.cos.low, b.cos.long, b.cos.cool]).toEqual([undefined, undefined, undefined]); }
});
