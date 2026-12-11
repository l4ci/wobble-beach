import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { PARTS } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';

/** Parts with a loose piece that bends with the movement (#2302). */
const LOOSE = [
  'scarf', 'ponytail', 'pigtails', 'mullet', 'dreadlocks', 'surferhair', 'whitescarf', 'bandana',
  'herocape', 'vampirecape', 'ghostsheet', 'tutu', 'tailcoat',
  'necktie', 'whistle', 'camera', 'goldmedal', 'stethoscope', 'shellnecklace', 'lei', 'goldchain',
  'bobblebeanie', 'elfhat', 'santahat', 'witchhat', 'nemes', 'treestar', 'heartantennae', 'propellercap',
] as const;

/** Candidates left rigid (reasons in the PR): lionmane is a closed disc behind the head with no hanging piece; bowtie has no hanging end and only tilts. */
const RIGID = ['lionmane', 'bowtie', 'batwings', 'earmuffs'] as const;

type Mat = [number, number, number, number, number, number];
const mul = (m: Mat, [a, b, c, d, e, f]: Mat): Mat =>
  [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];

/** Draws a part and returns its draw calls and the world points of its path (controls, ends, arc centres). */
function draw(id: string, f: PartFrame) {
  const log: string[] = [];
  const pts: Array<[number, number]> = [];
  let m: Mat = [1, 0, 0, 1, 0, 0];
  const stack: Mat[] = [];
  const at = (x: number, y: number) => pts.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const ops: Record<string, (...a: number[]) => void> = {
    save: () => { stack.push(m); }, restore: () => { m = stack.pop() ?? m; },
    translate: (x, y) => { m = mul(m, [1, 0, 0, 1, x, y]); },
    scale: (x, y) => { m = mul(m, [x, 0, 0, y, 0, 0]); },
    rotate: (t) => { m = mul(m, [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0]); },
    transform: (a, b, c, d, e, g) => { m = mul(m, [a, b, c, d, e, g]); },
    moveTo: at, lineTo: at, arc: at, ellipse: at,
    quadraticCurveTo: (a, b, c, d) => { at(a, b); at(c, d); },
    bezierCurveTo: (a, b, c, d, e, g) => { at(a, b); at(c, d); at(e, g); },
  };
  const ctx = new Proxy({}, {
    get: (_t, op: string) => {
      if (op === 'createLinearGradient' || op === 'createRadialGradient') return () => ({ addColorStop: () => {} });
      if (op === 'measureText') return () => ({ width: 0 });
      return (...a: unknown[]) => { log.push(`${op}(${a.map((v) => typeof v === 'number' ? v.toFixed(3) : String(v)).join(',')})`); ops[op]?.(...(a as number[])); };
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  PARTS[id].drawBehind?.(ctx, f);
  PARTS[id].draw(ctx, f);
  return { log, pts };
}

const frame = (id: string, idx: 0 | 1, swing?: { a: number; b: number }): PartFrame =>
  ({ ...anchorFrames(blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, idx, 0), 200, 300, idx, PALETTES.Orange, 0)[PARTS[id].anchor], swing });
const meanX = (pts: Array<[number, number]>) => pts.reduce((s, [x]) => s + x, 0) / pts.length;

describe.each(LOOSE)('loose part %s', (id) => {
  it('has a swing strength', () => {
    expect(PARTS[id].swing ?? 0).toBeGreaterThan(0);
  });
  it('draws exactly its rest calls without swing and at zero swing', () => {
    for (const idx of [0, 1] as const) expect(draw(id, frame(id, idx, { a: 0, b: 0 })).log).toEqual(draw(id, frame(id, idx)).log);
  });
  it('trails behind the movement on both court sides', () => {
    // A positive world angle turns the loose tips toward −x (the character moves to +x), a negative one toward +x.
    // Each side is compared with a tiny swing of the same sign: a bent piece may split straight edges into more points.
    const x = (idx: 0 | 1, k: number) => meanX(draw(id, frame(id, idx, { a: 0.4 * k, b: 0.52 * k })).pts);
    for (const idx of [0, 1] as const) {
      expect(x(idx, 1), `idx ${idx}: positive swing moves the piece to −x`).toBeLessThan(x(idx, 0.005) - 0.05);
      expect(x(idx, -1), `idx ${idx}: negative swing moves the piece to +x`).toBeGreaterThan(x(idx, -0.005) + 0.05);
    }
  });
});

describe.each(RIGID)('rigid candidate %s', (id) => {
  it('stays fixed', () => {
    expect(PARTS[id].swing).toBeUndefined();
    expect(draw(id, frame(id, 0, { a: 0.4, b: 0.52 })).log).toEqual(draw(id, frame(id, 0)).log);
  });
});
