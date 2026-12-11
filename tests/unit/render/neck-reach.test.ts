import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { PARTS } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';

/** Squash, stretch, shrink and both sway directions, as on the contact sheet. */
const STATES = [
  { wob: 0, sway: 0, shrinkT: 0 }, { wob: 0.3, sway: 0, shrinkT: 0 }, { wob: -0.28, sway: 0, shrinkT: 0 },
  { wob: 0, sway: 12, shrinkT: 0 }, { wob: 0, sway: -12, shrinkT: 0 }, { wob: 0.3, sway: 12, shrinkT: 55 },
  { wob: -0.28, sway: -12, shrinkT: 55 },
];
const frames = () => STATES.flatMap(s => ([0, 1] as const).map(idx => {
  const g = blobGeometry({ ...s, wobT: 0 }, idx, 0);
  return { g, idx, f: anchorFrames(g, 100, 400, idx, PALETTES.Orange, 0) };
}));

describe('neck frame body edges', () => {
  it('names the same silhouette points as the body frame', () => {
    for (const { g, f } of frames()) {
      const { neck, body } = f;
      expect(neck.bodyEdgesAt).toBeDefined();
      const c = Math.cos(neck.rot), s = Math.sin(neck.rot);
      for (const y of [-6, -3, 0, 4, 8]) {
        const edges = neck.bodyEdgesAt!(y);
        for (const x of [edges.left, edges.right]) {
          // Neck local → unstretched blob space → body local (both frames share rot; origins 10 rest px apart).
          const bx = g.mx + c * x - s * y, by = -52 + s * x + c * y;
          const lx = c * (bx - g.mx) + s * (by + 42), ly = -s * (bx - g.mx) + c * (by + 42);
          const other = body.bodyEdgesAt!(ly);
          expect(Math.min(Math.abs(other.left - lx), Math.abs(other.right - lx))).toBeLessThan(1e-9);
        }
      }
    }
  });
});

type M = [number, number, number, number, number, number];
const mul = (m: M, a: number, b: number, c: number, d: number, e: number, f: number): M =>
  [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];

/** World points of every path vertex (control points excluded), through translate/scale/rotate. */
function vertices(id: string, f: PartFrame): Array<{ x: number; y: number }> {
  let m: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [], out: Array<{ x: number; y: number }> = [];
  const put = (x: number, y: number) => out.push({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  const ops: Record<string, (...a: number[]) => void> = {
    save: () => { stack.push(m); }, restore: () => { m = stack.pop() ?? m; },
    translate: (x, y) => { m = mul(m, 1, 0, 0, 1, x, y); },
    scale: (x, y) => { m = mul(m, x, 0, 0, y, 0, 0); },
    rotate: (r) => { m = mul(m, Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0); },
    moveTo: put, lineTo: put,
    quadraticCurveTo: (_cx, _cy, x, y) => put(x, y),
    bezierCurveTo: (_a, _b, _c, _d, x, y) => put(x, y),
  };
  const ctx = new Proxy({}, { get: (_t, op: string) => ops[op] ?? (() => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
  PARTS[id].draw(ctx, f);
  return out;
}

/** Path vertices each part needs at or past the silhouette per side (tolerance in rest px):
 * one strap or cord end, or both corners (top and bottom) of a band. */
const REACH: ReadonlyArray<readonly [string, number]> = [
  ['whistle', 1], ['goldmedal', 1], ['camera', 1], ['shellnecklace', 1], ['bandana', 1], ['whitescarf', 2], ['scarf', 2],
];
const TOL = 0.8;

describe.each(REACH)('%s', (id, need) => {
  it('reaches the body outline on both sides in every body state and both facings', () => {
    for (const { g, f } of frames()) {
      const { neck, body } = f, c = Math.cos(body.rot), s = Math.sin(body.rot);
      const sx = g.sx * g.shr, sy = g.sy * g.shr;
      let left = 0, right = 0;
      for (const p of vertices(id, neck)) {
        // World → body local before the body stretch (inverse of T·S·R), read against the body frame's own edges.
        const ux = (p.x - body.x) / sx, uy = (p.y - body.y) / sy;
        const x = c * ux + s * uy, y = -s * ux + c * uy;
        if (y < -16 || y > 4) continue;   // neck slot band (neck y −6…14 sits 10 px higher; rot is small)
        const e = body.bodyEdgesAt!(y);
        if (x - e.left <= TOL) left++;
        if (x - e.right >= -TOL) right++;
      }
      expect(left, `${id} vertices at the left outline`).toBeGreaterThanOrEqual(need);
      expect(right, `${id} vertices at the right outline`).toBeGreaterThanOrEqual(need);
    }
  });
});

describe.each(['necktie', 'bowtie'])('%s', (id) => {
  it('tilts a little, mirrored with the facing', () => {
    const rotations = (facing: 1 | -1) => {
      const r: number[] = [];
      const ctx = new Proxy({}, { get: (_t, op: string) => (...a: number[]) => { if (op === 'rotate') r.push(a[0]); }, set: () => true }) as unknown as CanvasRenderingContext2D;
      PARTS[id].draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing });
      return r.filter(v => v !== 0);
    };
    const right = rotations(1), left = rotations(-1);
    expect(right).toHaveLength(1);
    expect(Math.abs(right[0])).toBeGreaterThan(0.05);
    expect(Math.abs(right[0])).toBeLessThan(0.3);
    expect(left).toEqual([-right[0]]);
  });
});
