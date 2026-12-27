import { fillStroke } from './hat';

/** Webbed foot on the ground, seen from the front: ankle at (x, 34), three toes down to y 43, the lowest line every figure window shows. */
export function webbedFoot(ctx: CanvasRenderingContext2D, x: number, fill: string, edge: string): void {
  ctx.beginPath(); ctx.moveTo(x - 2.5, 35);
  ctx.quadraticCurveTo(x - 5, 39, x - 9.5, 40.5); ctx.quadraticCurveTo(x - 10, 42.8, x - 7, 42.5);
  ctx.quadraticCurveTo(x - 4, 41, x - 1.5, 42.6); ctx.quadraticCurveTo(x, 43.4, x + 1.5, 42.6);
  ctx.quadraticCurveTo(x + 4, 41, x + 7, 42.5); ctx.quadraticCurveTo(x + 10, 42.8, x + 9.5, 40.5);
  ctx.quadraticCurveTo(x + 5, 39, x + 2.5, 35); ctx.quadraticCurveTo(x, 33.5, x - 2.5, 35); ctx.closePath();
  fillStroke(ctx, fill, edge);
}

/** A limb of straight pieces with round joints: its width, then the points from the root out. */
export type Tube = readonly [width: number, ...points: number[]];
/** Thin limbs with one common outline (1.8 px), open at their roots; `pads` are round ends as [x, y, radius]. */
export function tubes(ctx: CanvasRenderingContext2D, lines: readonly Tube[], fill: string, edge: string, pads: readonly (readonly [number, number, number])[] = []): void {
  for (const [colour, grow] of [[edge, 1.8], [fill, 0]] as const) {
    ctx.strokeStyle = ctx.fillStyle = colour;
    for (const [w, x, y, ...rest] of lines) {
      // The fill starts a little before the root and so covers the end of the outline there
      const k = grow ? 0 : 2.4 / Math.hypot(rest[0]! - x!, rest[1]! - y!);
      ctx.lineWidth = w + 2 * grow;
      ctx.beginPath(); ctx.moveTo(x! - (rest[0]! - x!) * k, y! - (rest[1]! - y!) * k);
      for (let i = 0; i < rest.length; i += 2) ctx.lineTo(rest[i]!, rest[i + 1]!);
      ctx.stroke();
    }
    for (const [x, y, r] of pads) { ctx.beginPath(); ctx.arc(x, y, r + grow, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.lineWidth = 1.8;
}

/** Furry arms, open at the shoulder: two that hang beside the body, one that rests on it and leaves the back free for a tail. */
const ARMS = {
  back: [-21, 3, -30, 2, -37, 9, -40, 19, -42.5, 29, -31, 32, -28.5, 24, -27, 19, -25, 16, -20, 12.5],
  front: [22, 3, 31, 2, 37, 9, 40, 19, 42.5, 29, 31.5, 32, 29, 24, 27.5, 19, 26, 16, 21, 12.5],
  resting: [-25, 4, -31, 12, -29, 21, -20, 24.5, -12, 28, -4.5, 22.5, -9.5, 17.5, -13.5, 15.5, -17, 13, -15, 6],
} as const;
/** One arm of `ARMS`; `paw` colours its end, `toes` draws two toe lines there. */
export function arm(ctx: CanvasRenderingContext2D, which: keyof typeof ARMS, fill: string, edge: string, paw?: string, toes = false): void {
  const p = ARMS[which];
  const outline = (): void => {
    ctx.beginPath(); ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 6) ctx.bezierCurveTo(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!, p[i + 4]!, p[i + 5]!);
  };
  outline(); fillStroke(ctx, fill, edge);
  if (paw) {
    ctx.save(); ctx.clip(); ctx.beginPath();
    if (which === 'resting') { ctx.moveTo(-19.5, 30); ctx.quadraticCurveTo(-13.5, 21, -14.5, 12); ctx.lineTo(0, 12); ctx.lineTo(0, 30); }
    else { ctx.moveTo(-44, 22); ctx.quadraticCurveTo(0, 14, 44, 22); ctx.lineTo(44, 34); ctx.lineTo(-44, 34); }
    ctx.fillStyle = paw; ctx.fill(); ctx.restore();
    outline(); ctx.stroke();
  }
  if (!toes) return;
  ctx.save(); ctx.lineWidth = 1.3; ctx.beginPath();
  if (which === 'resting') { ctx.moveTo(-7.6, 20.8); ctx.lineTo(-10.8, 20.2); ctx.moveTo(-9.8, 24.2); ctx.lineTo(-12.4, 22.4); }
  else { const s = which === 'back' ? -1 : 1; ctx.moveTo(s * 36.8, 28); ctx.lineTo(s * 36.2, 24.5); ctx.moveTo(s * 33, 28); ctx.lineTo(s * 33.2, 24.5); }
  ctx.stroke(); ctx.restore();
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
