import { describe, expect, it } from 'vitest';
import { BLOB_SPEED, BLOB_JUMP } from '../../../src/config/constants';
import { PALETTES } from '../../../src/data/colors';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { scarf } from '../../../src/render/skins/parts/scarf';
import { bend } from '../../../src/render/skins/swing-bend';
import { holdSwing, kickSwing, newSwing, resetSwing, stepSwing, swingAt, swingTick, SWING_FULL, type SwingState } from '../../../src/render/skins/swing-spring';
import type { PartFrame } from '../../../src/render/skins/types';
import { recordingCanvas } from '../fx/recording-canvas';

const run = (s: SwingState, ticks: number, dx: number, dy: number, facing: 1 | -1): SwingState => {
  for (let i = 0; i < ticks; i++) stepSwing(s, dx, dy, facing);
  return s;
};
const neck = (idx: 0 | 1, swing?: { a: number; b: number }): PartFrame =>
  ({ ...anchorFrames(blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, idx, 0), 200, 300, idx, PALETTES.Orange, 0).neck, swing });
/** World x of a local point of the scarf tail, drawn in the tail's mirrored frame (scale −facing). */
const tipWorldX = (f: PartFrame): number => {
  const [x] = bend(f, [18.5, 4.5], [19.5, 9], 1, (-f.facing) as 1 | -1)(25, 13, 2);
  return -f.facing * x;
};

describe('stepSwing', () => {
  it('moving forward swings the tail back', () => {
    for (const facing of [1, -1] as const) {
      const s = run(newSwing(), 12, facing * BLOB_SPEED, 0, facing);
      const f = neck(facing === 1 ? 0 : 1, { a: s.a, b: s.b });
      // Back is −facing: the tip moves further to the back than at rest.
      expect(-facing * (tipWorldX(f) - tipWorldX(neck(facing === 1 ? 0 : 1))), `facing ${facing}`).toBeGreaterThan(1);
    }
  });
  it('moving back swings the tail forward, on both court sides', () => {
    for (const facing of [1, -1] as const) {
      const s = run(newSwing(), 12, -facing * BLOB_SPEED, 0, facing);
      const f = neck(facing === 1 ? 0 : 1, { a: s.a, b: s.b });
      expect(facing * (tipWorldX(f) - tipWorldX(neck(facing === 1 ? 0 : 1))), `facing ${facing}`).toBeGreaterThan(1);
    }
  });
  it('the tip lags behind the base joint', () => {
    const s = run(newSwing(), 3, BLOB_SPEED, 0, 1);
    expect(s.a).toBeGreaterThan(0);
    expect(Math.abs(s.b)).toBeLessThan(Math.abs(s.a));
  });
  it('reacts to a jump and to a landing', () => {
    const jump = run(newSwing(), 4, 0, BLOB_JUMP, 1);
    expect(Math.abs(jump.a)).toBeGreaterThan(0.05);
    const land = run(run(newSwing(), 20, 0, 8, 1), 4, 0, 0, 1);
    expect(Math.abs(land.va)).toBeGreaterThan(0.01);
  });
  it('reacts to a ball hit', () => {
    const s = newSwing(); kickSwing(s, 10); stepSwing(s, 0, 0, 1);
    expect(Math.abs(s.a)).toBeGreaterThan(0.01);
  });
  it('settles below 0.01 rad within 30 ticks after a step input', () => {
    for (const [dx, dy] of [[BLOB_SPEED, 0], [-BLOB_SPEED, 0], [0, 12], [-BLOB_SPEED, BLOB_JUMP]]) {
      const s = run(newSwing(), 40, dx, dy, 1);
      expect(Math.abs(s.a) + Math.abs(s.b), `before stop ${dx},${dy}`).toBeGreaterThan(0.1);
      run(s, 30, 0, 0, 1);
      expect(Math.abs(s.a), `a ${dx},${dy}`).toBeLessThan(0.01);
      expect(Math.abs(s.b), `b ${dx},${dy}`).toBeLessThan(0.01);
    }
  });
  it('gives equal angles for equal input', () => {
    const input = Array.from({ length: 90 }, (_, i) => [Math.sin(i / 7) * BLOB_SPEED, i % 30 < 8 ? BLOB_JUMP / 2 : 6] as const);
    const a = newSwing(), b = newSwing();
    for (const [dx, dy] of input) { stepSwing(a, dx, dy, -1); stepSwing(b, dx, dy, -1); }
    expect(a).toEqual(b);
  });
  it('resets to rest on a discontinuity', () => {
    const s = run(newSwing(), 10, BLOB_SPEED, BLOB_JUMP, 1);
    resetSwing(s);
    expect(s).toEqual(newSwing());
    expect(swingAt(s, 0.5)).toEqual({ a: 0, b: 0 });
  });
  it('blends the previous and the current angles with the frame alpha, and holds still while paused', () => {
    const s = run(newSwing(), 5, BLOB_SPEED, 0, 1);
    const mid = swingAt(s, 0.5);
    expect(mid.a).toBeCloseTo((s.prevA + s.a) / 2, 9);
    expect(mid.b).toBeCloseTo((s.prevB + s.b) / 2, 9);
    expect(s.prevA).not.toBe(s.a);
    holdSwing(s);
    expect(swingAt(s, 0)).toEqual(swingAt(s, 1));
  });
});

describe('bend', () => {
  it('maps every point to itself without swing and at rest', () => {
    for (const f of [neck(0), neck(0, { a: 0, b: 0 })]) {
      const at = bend(f, [18.5, 4.5], [19.5, 9], 1, -1);
      for (const seg of [0, 1, 2] as const) expect(at(25, 13, seg)).toEqual([25, 13]);
    }
  });
  it('keeps the fixed part and both joints in place, and scales with the strength', () => {
    const f = neck(0, { a: 0.4, b: 0.6 });
    const at = bend(f, [18.5, 4.5], [19.5, 9], 1, 1), half = bend(f, [18.5, 4.5], [19.5, 9], 0.5, 1);
    expect(at(14, 5, 0)).toEqual([14, 5]);
    expect(at(18.5, 4.5, 1)[0]).toBeCloseTo(18.5, 9);
    const [jx, jy] = at(19.5, 9, 1), [kx, ky] = at(19.5, 9, 2);
    expect(kx).toBeCloseTo(jx, 9); expect(ky).toBeCloseTo(jy, 9);
    expect(Math.abs(half(25, 13, 2)[0] - 25)).toBeLessThan(Math.abs(at(25, 13, 2)[0] - 25));
  });
});

describe('scarf', () => {
  const calls = (f: PartFrame) => { const r = recordingCanvas(); scarf.draw(r.ctx, f); return r.calls; };
  it('draws the same calls at rest with and without the swing field', () => {
    for (const idx of [0, 1] as const) expect(calls(neck(idx, { a: 0, b: 0 }))).toEqual(calls(neck(idx)));
  });
  it('draws the old four-corner tail path at rest, as before the swing', () => {
    const lines = calls(neck(0)).filter(c => c[0] === 'lineTo').map(c => c.slice(1).join(','));
    expect(lines).toContain('23,4');
    expect(lines.indexOf('25,13')).toBe(lines.indexOf('23,4') + 1);
    expect(lines).not.toContain('24,8.5');
  });
  it('bends only the tail when swinging, as one closed path with its hinge vertices', () => {
    const rest = calls(neck(0)), swung = calls(neck(0, SWING_FULL));
    const others = (c: ReturnType<typeof calls>) => c.filter(x => x[0] !== 'lineTo');
    expect(others(swung)).toEqual(others(rest));
    expect(swung.filter(c => c[0] === 'lineTo')).toHaveLength(rest.filter(c => c[0] === 'lineTo').length + 2);
    expect(scarf.swing).toBeGreaterThan(0);
  });
});

describe('swingTick', () => {
  const tick = (moved: boolean, sameSource: boolean, sameFrame: boolean, phase: string) => swingTick({ moved, sameSource, sameFrame, phase });
  it.each([
    ['a continuous match tick steps', true, true, false, 'play', 'step'],
    ['a continuous tick on the result screen steps', true, true, false, 'over', 'step'],
    ['a new match resets', false, false, false, 'countdown', 'reset'],
    ['a replay seek resets', false, true, false, 'play', 'reset'],
    ['a teleport resets', false, true, false, 'serve', 'reset'],
    ['a dropped online correction resets', false, false, false, 'play', 'reset'],
    ['a pause holds the pose', false, true, true, 'paused', 'hold'],
    ['leaving the match resets', false, true, true, 'menu', 'reset'],
    ['the tournament bracket resets', false, true, true, 'tourney', 'reset'],
    ['movement outside a match resets', true, true, false, 'menu', 'reset'],
  ] as const)('%s', (_name, moved, sameSource, sameFrame, phase, want) => {
    expect(tick(moved, sameSource, sameFrame, phase)).toBe(want);
  });
});
