import { applyBodyTransform } from '../body-transform';
import type { PartFrame } from '../types';
import { fillStroke } from './hat';

type Point = readonly [x: number, y: number];
/** Centre line of a tentacle: a cubic curve from the root, then a second one that curls the tip. */
export type TentacleLine = readonly [Point, Point, Point, Point, Point, Point, Point];

/** Shared frame of the animal bodies: `save`, body transform, +x = front, round lines of the costume heads (1.8 px). */
export function beginBody(ctx: CanvasRenderingContext2D, f: PartFrame): void {
  ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.8;
}

/** Webbed foot on the ground, seen from the front: ankle at (x, 34), three toes down to y 43, the lowest line every figure window shows. */
export function webbedFoot(ctx: CanvasRenderingContext2D, x: number, fill: string, edge: string): void {
  ctx.beginPath(); ctx.moveTo(x - 2.5, 35);
  ctx.quadraticCurveTo(x - 5, 39, x - 9.5, 40.5); ctx.quadraticCurveTo(x - 10, 42.8, x - 7, 42.5);
  ctx.quadraticCurveTo(x - 4, 41, x - 1.5, 42.6); ctx.quadraticCurveTo(x, 43.4, x + 1.5, 42.6);
  ctx.quadraticCurveTo(x + 4, 41, x + 7, 42.5); ctx.quadraticCurveTo(x + 10, 42.8, x + 9.5, 40.5);
  ctx.quadraticCurveTo(x + 5, 39, x + 2.5, 35); ctx.quadraticCurveTo(x, 33.5, x - 2.5, 35); ctx.closePath();
  fillStroke(ctx, fill, edge);
}

const cubic = (a: Point, b: Point, c: Point, d: Point, t: number): Point => {
  const u = 1 - t, at = (i: 0 | 1) => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i];
  return [at(0), at(1)];
};
/** Point at `t` (0 root … 2 tip) of the centre line. */
export const tentaclePoint = (l: TentacleLine, t: number): Point =>
  t <= 1 ? cubic(l[0], l[1], l[2], l[3], t) : cubic(l[3], l[4], l[5], l[6], t - 1);

const STEPS = 20;
/** Tentacle that tapers from half width `root` to `tip`; the root end stays without an outline, so it grows out of the suit. */
export function tentacle(ctx: CanvasRenderingContext2D, line: TentacleLine, root: number, tip: number, fill: string, edge: string): void {
  const left: Point[] = [], right: Point[] = [];
  let angle = 0;
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS * 2, [x, y] = tentaclePoint(line, t), r = root + (tip - root) * i / STEPS;
    const [x0, y0] = tentaclePoint(line, Math.max(0, t - 0.02)), [x1, y1] = tentaclePoint(line, Math.min(2, t + 0.02));
    angle = Math.atan2(y1 - y0, x1 - x0);
    const nx = -Math.sin(angle) * r, ny = Math.cos(angle) * r;
    left.push([x + nx, y + ny]); right.push([x - nx, y - ny]);
  }
  const [ex, ey] = line[6];
  ctx.beginPath();
  left.forEach(([x, y], i) => { if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.arc(ex, ey, tip, angle + Math.PI / 2, angle - Math.PI / 2, true);
  for (const [x, y] of right.reverse()) ctx.lineTo(x, y);
  fillStroke(ctx, fill, edge);
}
