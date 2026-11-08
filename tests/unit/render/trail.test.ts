import { expect, it } from 'vitest';
import { trailTarget, smoothTrail, TRAIL_BAND } from '../../../src/render/trail';

it('target rises continuously across the speed band, never nothing -> full in one step', () => {
  const [lo, hi] = TRAIL_BAND;
  expect(trailTarget(lo - 1, true)).toBe(0);
  expect(trailTarget(hi + 1, true)).toBe(1);
  let prev = 0;
  for (let s = lo; s <= hi; s += 0.1) {
    const v = trailTarget(s, true);
    expect(v).toBeGreaterThanOrEqual(prev);
    expect(v - prev).toBeLessThan(0.1);
    prev = v;
  }
  expect(trailTarget(10.5, true)).toBeGreaterThan(0);
  expect(trailTarget(10.5, true)).toBeLessThan(1);
});

it('is zero when the rally is not live', () => { expect(trailTarget(20, false)).toBe(0); });

it('smoothing damps a one-tick speed dip near the band edge', () => {
  let v = 1;
  v = smoothTrail(v, 0);
  expect(v).toBeGreaterThan(0.5);
  v = smoothTrail(v, 1);
  expect(v).toBeGreaterThan(0.7);
});

it('fades out over several ticks when the rally ends, reaching zero', () => {
  let v = 1; const seen: number[] = [];
  for (let i = 0; i < 80; i++) { v = smoothTrail(v, 0); seen.push(v); }
  expect(seen[0]).toBeGreaterThan(0.5);
  expect(seen[0]).toBeLessThan(1);
  expect(seen.at(-1)).toBe(0);
  for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeLessThanOrEqual(seen[i - 1]);
});
