import { expect, it } from 'vitest';
import { kiteGeometry, nearestCurvePoint, quadraticPoint, splitCurve } from '../../../src/fx/gimmick-geometry';

it('locates painted string samples and splits at their exact parameter for both directions and sea modes', () => {
  for (const dir of [-1, 1])
    for (const sea of [false, true])
      for (const scale of [.5, 1, 2])
        for (const u of [.2, .5, .8]) {
          const c = kiteGeometry({ x: 500, y: 120, t: 31, dir }, sea).string;
          const p = quadraticPoint(c, u), nearest = nearestCurvePoint(c, p, scale), halves = splitCurve(c, u);
          expect(nearest.u).toBeCloseTo(u, 5);
          expect(nearest.distance).toBeLessThan(.001);
          expect(halves.upper.p2).toEqual(p);
          expect(halves.lower.p0).toEqual(p);
          expect(quadraticPoint(halves.upper, .4).x).toBeCloseTo(quadraticPoint(c, u * .4).x, 8);
        }
});

it('handles a degenerate curve and measures a miss', () => {
  const p = { x: 20, y: 30 };
  expect(nearestCurvePoint({ p0: p, p1: p, p2: p }, { x: 23, y: 34 }).distance).toBe(5);
});
