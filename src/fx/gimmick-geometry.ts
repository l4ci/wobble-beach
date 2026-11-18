import { GROUND } from '../config/constants';

import type { Point, Curve } from '../config/gimmick-state';
export type { Point, Curve } from '../config/gimmick-state';

export const KITE_BOAT_DX = 190;
export const KITE_BOAT_Y = 446;
export const kiteBoatX = (g: { x: number; dir: number }): number => g.x - KITE_BOAT_DX * g.dir;

export function kiteGeometry(g: { x: number; y: number; dir: number; t: number }, sea: boolean) {
  const body = { x: g.x + Math.sin(g.t * .03) * 22, y: g.y + Math.sin(g.t * .05) * 8 };
  const boat = { x: kiteBoatX(g), y: KITE_BOAT_Y };
  return {
    body,
    boat,
    angle: Math.sin(g.t * .03) * .25 - g.dir * .35,
    string: {
      p0: { x: body.x, y: body.y + 10 },
      p1: { x: body.x - (sea ? 90 : 120) * g.dir, y: body.y + (sea ? 190 : 220) },
      p2: sea ? { x: boat.x, y: boat.y - 8 } : { x: body.x - 260 * g.dir, y: GROUND + 60 },
    },
  };
}

export function quadraticPoint(c: Curve, u: number): Point {
  const v = 1 - u;
  return {
    x: v * v * c.p0.x + 2 * v * u * c.p1.x + u * u * c.p2.x,
    y: v * v * c.p0.y + 2 * v * u * c.p1.y + u * u * c.p2.y,
  };
}

/** De Casteljau subdivision; both halves share the exact point B(u). */
export function splitCurve(c: Curve, u: number): { upper: Curve; lower: Curve } {
  const mix = (a: Point, b: Point): Point => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  const point = quadraticPoint(c, u);
  return {
    upper: { p0: c.p0, p1: mix(c.p0, c.p1), p2: point },
    lower: { p0: point, p1: mix(c.p1, c.p2), p2: c.p2 },
  };
}

/** Adaptive chords deviate by at most half a CSS pixel; refine the winning interval on the actual curve. */
export function nearestCurvePoint(c: Curve, p: Point, scale = 1): { u: number; point: Point; distance: number } {
  if (c.p0.x === c.p1.x && c.p0.y === c.p1.y && c.p0.x === c.p2.x && c.p0.y === c.p2.y) {
    return { u: 0, point: c.p0, distance: Math.hypot(c.p0.x - p.x, c.p0.y - p.y) };
  }
  const tolerance = .5 / (Number.isFinite(scale) && scale > 0 ? scale : 1);
  let bestDistance = Infinity, lo = 0, hi = 1;
  const flatten = (part: Curve, from: number, to: number, depth: number): void => {
    const deviation = Math.hypot(part.p0.x - 2 * part.p1.x + part.p2.x, part.p0.y - 2 * part.p1.y + part.p2.y) / 4;
    if (deviation > tolerance && depth < 12) {
      const halves = splitCurve(part, .5), mid = (from + to) / 2;
      flatten(halves.upper, from, mid, depth + 1);
      flatten(halves.lower, mid, to, depth + 1);
      return;
    }
    const dx = part.p2.x - part.p0.x, dy = part.p2.y - part.p0.y, length2 = dx * dx + dy * dy;
    const projection = length2 ? Math.max(0, Math.min(1, ((p.x - part.p0.x) * dx + (p.y - part.p0.y) * dy) / length2)) : 0;
    const distance = Math.hypot(p.x - part.p0.x - projection * dx, p.y - part.p0.y - projection * dy);
    if (distance < bestDistance) {
      bestDistance = distance;
      lo = from;
      hi = to;
    }
  };
  flatten(c, 0, 1, 0);
  const distance2 = (u: number): number => {
    const q = quadraticPoint(c, u);
    return (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
  };
  const from = lo, to = hi;
  for (let i = 0; i < 48; i++) {
    const left = (2 * lo + hi) / 3, right = (lo + 2 * hi) / 3;
    if (distance2(left) <= distance2(right)) hi = right;
    else lo = left;
  }
  const candidates = [from, to, (lo + hi) / 2];
  const u = candidates.reduce((best, value) => distance2(value) < distance2(best) ? value : best);
  const point = quadraticPoint(c, u);
  return { u, point, distance: Math.hypot(point.x - p.x, point.y - p.y) };
}


/** Shared centreline for the painted arm and its tap target, including the quick retreat. */
export function octopusGeometry(g: { x: number; y: number; t: number; dir: number; sink?: number }): { curve: Curve; up: number } {
  const up = Math.max(0, Math.min(1, g.t / 60, (300 - g.t) / 60)) * (g.sink === undefined ? 1 : Math.max(0, 1 - g.sink / 24));
  return { up, curve: {
    p0: { x: g.x, y: g.y },
    p1: { x: g.x - 14 * g.dir * up, y: g.y - 25 * up },
    p2: { x: g.x + (12 + Math.sin(g.t * .07) * 10) * g.dir * up, y: g.y - 45 * up },
  } };
}
