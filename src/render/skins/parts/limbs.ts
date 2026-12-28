import { LIMB_SWING, plainPath, type SwingPath, swingPath } from '../swing';
import type { PartFrame } from '../types';
import { fillStroke } from './hat';

/** Pair of furry arms, open at the shoulder: they hang beside the body and end outside it. A figure stands half turned, so `back` is
 * the near arm (`drawOver`) and `front`, on the side it looks to, the far one behind the body (`drawBehind`). */
const ARMS = {
  back: [-21, 3, -30, 2, -37, 9, -40, 19, -42.5, 29, -31, 32, -28.5, 24, -27, 19, -25, 16, -20, 12.5],
  front: [22, 3, 31, 2, 37, 9, 40, 19, 42.5, 29, 31.5, 32, 29, 24, 27.5, 19, 26, 16, 21, 12.5],
} as const;
/** One arm of `ARMS`; `paw` colours its end, `toes` draws two toe lines there. It swings from the shoulder; the result bends what lies on it. */
export function arm(ctx: CanvasRenderingContext2D, f: PartFrame, which: keyof typeof ARMS, fill: string, edge: string, paw?: string, toes = false): SwingPath {
  const a = ARMS[which], s = Math.sign(a[0]), p = swingPath(ctx, f, [s * 23, 9], [s * 36, 22], LIMB_SWING, f.facing);
  const outline = (): void => {
    ctx.beginPath(); p.moveTo(a[0], a[1]);
    for (let i = 2; i < a.length; i += 6) p.bezierCurveTo(a[i]!, a[i + 1]!, a[i + 2]!, a[i + 3]!, a[i + 4]!, a[i + 5]!);
  };
  outline(); fillStroke(ctx, fill, edge);
  if (paw) {
    ctx.save(); ctx.clip(); ctx.beginPath();
    p.moveTo(s * 44, 22); p.quadraticCurveTo(s * 32, 18.5, s * 20, 18.5); p.lineTo(s * 20, 34); p.lineTo(s * 44, 34);
    ctx.fillStyle = paw; ctx.fill(); ctx.restore();
    outline(); ctx.stroke();
  }
  if (!toes) return p;
  ctx.save(); ctx.lineWidth = 1.3; ctx.beginPath();
  p.moveTo(s * 36.8, 28); p.lineTo(s * 36.2, 24.5); p.moveTo(s * 33, 28); p.lineTo(s * 33.2, 24.5);
  ctx.stroke(); ctx.restore();
  return p;
}

/** Two round paws on the ground, with two toe lines each. */
export function pawFeet(ctx: CanvasRenderingContext2D, fill: string, edge: string): void {
  for (const x of [-13, 14]) {
    ctx.beginPath(); ctx.ellipse(x, 38.2, 9.5, 4.8, 0, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
    ctx.save(); ctx.lineWidth = 1.3; ctx.beginPath();
    for (const t of [-3, 3]) { ctx.moveTo(x + t, 42); ctx.lineTo(x + t, 38.8); }
    ctx.stroke(); ctx.restore();
  }
}

type Point = readonly [x: number, y: number];
/** Centre line of a tentacle: a cubic curve from the root, then a second one that curls the tip. */
export type TentacleLine = readonly [Point, Point, Point, Point, Point, Point, Point];

const cubic = (a: Point, b: Point, c: Point, d: Point, t: number): Point => {
  const u = 1 - t, at = (i: 0 | 1) => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i];
  return [at(0), at(1)];
};
/** Point at `t` (0 root … 2 tip) of the centre line. */
export const tentaclePoint = (l: TentacleLine, t: number): Point =>
  t <= 1 ? cubic(l[0], l[1], l[2], l[3], t) : cubic(l[3], l[4], l[5], l[6], t - 1);

const STEPS = 20;
/** Tentacle that tapers from half width `root` to `tip`; the root end stays without an outline, so it grows out of the suit; `p` bends it. */
export function tentacle(ctx: CanvasRenderingContext2D, line: TentacleLine, root: number, tip: number, fill: string, edge: string, p: SwingPath = plainPath(ctx)): void {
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
  left.forEach(([x, y], i) => { if (i) ctx.lineTo(...p.at(x, y)); else ctx.moveTo(...p.at(x, y)); });
  p.rigid(ex, ey, () => ctx.arc(ex, ey, tip, angle + Math.PI / 2, angle - Math.PI / 2, true));
  for (const [x, y] of right.reverse()) ctx.lineTo(...p.at(x, y));
  fillStroke(ctx, fill, edge);
}
