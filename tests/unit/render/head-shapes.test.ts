import { describe, expect, it } from 'vitest';
import { BLOB_R_UP } from '../../../src/config/constants';
import { buildBodyPath } from '../../../src/render/skins/body';
import { blobGeometry } from '../../../src/render/skins/geometry';
import { HEAD_SHAPES } from '../../../src/render/skins/head-shapes';
import { SHEET_STATES } from '../../../src/render/skins/sheet';

type Point = readonly [number, number];
const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// Sample the actual body path, including implicit arc connections and its closing edge.
function contour() {
  const points: Point[] = [];
  let closed = false;
  const last = () => points[points.length - 1];
  const ctx = {
    beginPath() { points.length = 0; },
    arc(x: number, y: number, r: number, a: number, b: number) {
      for (let i = 0; i <= 80; i++) points.push([x + r * Math.cos(a + (b - a) * i / 80), y + r * Math.sin(a + (b - a) * i / 80)]);
    },
    quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
      const [sx, sy] = last();
      for (let i = 1; i <= 40; i++) { const t = i / 40, u = 1 - t; points.push([u * u * sx + 2 * u * t * cx + t * t * x, u * u * sy + 2 * u * t * cy + t * t * y]); }
    },
    bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number) {
      const [sx, sy] = last();
      for (let i = 1; i <= 40; i++) { const t = i / 40, u = 1 - t; points.push([u ** 3 * sx + 3 * u * u * t * ax + 3 * u * t * t * bx + t ** 3 * x, u ** 3 * sy + 3 * u * u * t * ay + 3 * u * t * t * by + t ** 3 * y]); }
    },
    closePath() { closed = true; points.push(points[0]); },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, points, isClosed: () => closed };
}

describe('spiky contour', () => {
  it.each(SHEET_STATES)('closes without crossings in $label', state => {
    const c = contour();
    buildBodyPath(c.ctx, blobGeometry({ ...state, wobT: 0 }, 0, 0), HEAD_SHAPES.spiky);
    expect(c.isClosed()).toBe(true);
    const crossings: string[] = [];
    for (let i = 1; i < c.points.length; i++) for (let j = i + 2; j < c.points.length; j++) {
      const a = c.points[i - 1], b = c.points[i], d = c.points[j - 1], e = c.points[j];
      if (cross(a, b, d) * cross(a, b, e) < -1e-10 && cross(d, e, a) * cross(d, e, b) < -1e-10) crossings.push(`${i}/${j}`);
    }
    expect(crossings).toEqual([]);
  });

  it('joins each spike root tangentially to the circular arc', () => {
    let endAngle = 0, endpoint: Point = [0, 0], curve = 0;
    const ctx = {
      arc(x: number, y: number, r: number, _a: number, b: number) { endAngle = b; endpoint = [x + r * Math.cos(b), y + r * Math.sin(b)]; },
      bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number) {
        if (curve++ % 2 === 0) {
          const tangent: Point = [-Math.sin(endAngle), Math.cos(endAngle)];
          const v = [ax - endpoint[0], ay - endpoint[1]];
          expect(cross([0, 0], tangent, [v[0], v[1]])).toBeCloseTo(0, 10);
          expect(v[0] * tangent[0] + v[1] * tangent[1]).toBeGreaterThan(0);
        } else {
          const a = Math.atan2(y, x), tangent: Point = [-Math.sin(a), Math.cos(a)];
          expect(cross([0, 0], tangent, [x - bx, y - by])).toBeCloseTo(0, 10);
          expect((x - bx) * tangent[0] + (y - by) * tangent[1]).toBeGreaterThan(0);
        }
        endpoint = [x, y];
      },
    } as unknown as CanvasRenderingContext2D;
    HEAD_SHAPES.spiky.arc(ctx, 0, 0, 23);
    expect(curve).toBe(10);
  });
});

type Call = { op: 'moveTo' | 'lineTo' | 'arc' | 'quadraticCurveTo'; args: number[] };

/** Zeichnet die Pfadaufrufe mit und führt den aktuellen Endpunkt mit. */
function record(shape: keyof typeof HEAD_SHAPES, ux = 3, uy = -70, r = BLOB_R_UP) {
  const calls: Call[] = [];
  const ctx = new Proxy({}, {
    get: (_t, op: string) => (...args: number[]) => { calls.push({ op: op as Call['op'], args }); },
  }) as unknown as CanvasRenderingContext2D;
  HEAD_SHAPES[shape].arc(ctx, ux, uy, r);
  const endOf = (c: Call): [number, number] => c.op === 'arc'
    ? [c.args[0] + Math.cos(c.args[4]) * c.args[2], c.args[1] + Math.sin(c.args[4]) * c.args[2]]
    : [c.args[c.args.length - 2], c.args[c.args.length - 1]];
  return { calls, end: endOf(calls[calls.length - 1]), endOf };
}

describe('HEAD_SHAPES.bumps', () => {
  const { calls, end, endOf } = record('bumps');

  it('setzt den Pfad ohne moveTo fort', () => {
    expect(calls.some((c) => c.op === 'moveTo')).toBe(false);
  });

  it('läuft mit nie fallenden Bogenwinkeln von links nach rechts', () => {
    const arcs = calls.filter((c) => c.op === 'arc');
    expect(arcs.length).toBe(3);
    let last = -Infinity;
    for (const a of arcs) {
      expect(a.args[3]).toBeGreaterThanOrEqual(last);
      expect(a.args[4]).toBeGreaterThanOrEqual(a.args[3]);
      last = a.args[4];
    }
  });

  it('ist stetig: jeder Bogen beginnt am Endpunkt der vorigen Noppe', () => {
    for (let i = 1; i < calls.length; i++) {
      const c = calls[i];
      if (c.op !== 'arc') continue;
      const [px, py] = endOf(calls[i - 1]);
      expect(c.args[0] + Math.cos(c.args[3]) * c.args[2]).toBeCloseTo(px, 9);
      expect(c.args[1] + Math.sin(c.args[3]) * c.args[2]).toBeCloseTo(py, 9);
    }
  });

  it('endet am selben Punkt wie plain', () => {
    const plain = record('plain').end;
    expect(Math.abs(end[0] - plain[0])).toBeLessThan(1e-9);
    expect(Math.abs(end[1] - plain[1])).toBeLessThan(1e-9);
  });
});
