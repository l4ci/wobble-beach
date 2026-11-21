import type { Shape } from './types';

/** Fixed integer hash → [0, 1). Pattern layouts are data: no Math.random, no simulation RNG. */
export function hash01(seed: number, n: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(n + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Body box in pattern coordinates (a bit larger than the silhouette; the body clip trims the rest). */
export const BODY_BOX = { x0: -34, y0: -96, x1: 34, y1: 2 } as const;

/**
 * Jittered grid over the body box: one candidate per cell, so spots spread evenly without clumps.
 * `jitter` is the share of a cell a centre may move. `gen` gets the jittered centre and a per-cell random source; it returns the shape(s) or null to skip.
 */
export function jitterGrid(seed: number, cell: number, gen: (x: number, y: number, rnd: (k: number) => number) => Shape | readonly Shape[] | null, jitter = 0.7): Shape[] {
  const out: Shape[] = [];
  let n = 0;
  for (let y = BODY_BOX.y0; y < BODY_BOX.y1; y += cell) {
    const row = Math.round((y - BODY_BOX.y0) / cell), shift = row % 2 ? cell / 2 : 0;   // offset rows: hex-like spacing
    for (let x = BODY_BOX.x0 - shift; x < BODY_BOX.x1; x += cell) {
      const id = n++, rnd = (k: number) => hash01(seed, id * 16 + k);
      const shape = gen(x + cell / 2 + (rnd(0) - 0.5) * cell * jitter, y + cell / 2 + (rnd(1) - 0.5) * cell * jitter, rnd);
      if (shape) out.push(...(Array.isArray(shape) ? shape : [shape as Shape]));
    }
  }
  return out;
}

const f = (v: number): string => (Math.round(v * 100) / 100).toString();

/** Smooth closed curve through the midpoints of a point ring (quadratic segments), as an SVG path. */
export function smoothRing(pts: readonly (readonly [number, number])[]): Shape {
  const mid = (i: number) => { const a = pts[i % pts.length]!, b = pts[(i + 1) % pts.length]!; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const; };
  const m0 = mid(0);
  let d = `M${f(m0[0])} ${f(m0[1])}`;
  for (let i = 1; i <= pts.length; i++) { const p = pts[i % pts.length]!, m = mid(i); d += `Q${f(p[0])} ${f(p[1])} ${f(m[0])} ${f(m[1])}`; }
  return { kind: 'path', d: d + 'Z' };
}

/** Irregular soft blob around (x, y): `k` points on a wobbly, rotated ellipse, smoothed. */
export function blobShape(x: number, y: number, rx: number, ry: number, rnd: (k: number) => number, k = 8, wobble = 0.35, rot = 0): Shape {
  const pts: [number, number][] = [];
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2, r = 1 - wobble / 2 + rnd(4 + i) * wobble;
    const ex = Math.cos(a) * rx * r, ey = Math.sin(a) * ry * r;
    pts.push([x + ex * Math.cos(rot) - ey * Math.sin(rot), y + ex * Math.sin(rot) + ey * Math.cos(rot)]);
  }
  return smoothRing(pts);
}
