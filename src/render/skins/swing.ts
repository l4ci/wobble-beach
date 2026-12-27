import type { PartFrame } from './types';

// Part-side helpers for loose pieces (#2302); the spring that sets `PartFrame.swing` is in `swing-spring.ts`.

/** Below this angle a piece counts as at rest and draws exactly its rest path. */
const REST = 1e-4;

/** Path calls of a loose piece; the points are local to the part, as in plain canvas calls. */
export interface SwingPath {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  /** Where a rest point of the piece lies now; for outlines that are fine enough to need no splitting. */
  at(x: number, y: number): readonly [number, number];
  /** Draws a rigid sub-piece (bead, pendant, pompom) that rides on the piece at (x, y) and turns with it. */
  rigid(x: number, y: number, draw: () => void): void;
}

/** Writer that passes every call to `ctx` unchanged: a piece at rest. */
export const plainPath = (ctx: CanvasRenderingContext2D): SwingPath => ({
  moveTo: (x, y) => ctx.moveTo(x, y),
  lineTo: (x, y) => ctx.lineTo(x, y),
  quadraticCurveTo: (cx, cy, x, y) => ctx.quadraticCurveTo(cx, cy, x, y),
  bezierCurveTo: (c1x, c1y, c2x, c2y, x, y) => ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x, y),
  at: (x, y) => [x, y],
  rigid: (_x, _y, draw) => draw(),
});

/** Straight edges of a bent piece are split into this many parts, so they curve with the bend. */
const SPLIT = 6;

/**
 * Path writer for a loose piece hinged at `j1` (base) and `j2` (tip joint), local to the part's frame.
 * The piece bends smoothly: no turn before `j1` (along the axis j1→j2), the base angle grows to full at `j2`,
 * and past `j2` the tip angle takes over within one more axis length. A piece that points up (j2 above j1)
 * turns the other way, so its tip also trails behind the movement. `strength` and `mirror` as in `bend`.
 * At rest or without `f.swing` every call goes to `ctx` unchanged, so the part draws exactly its rest path.
 */
export function swingPath(
  ctx: CanvasRenderingContext2D, f: Pick<PartFrame, 'swing'>,
  j1: readonly [number, number], j2: readonly [number, number], strength: number, mirror: 1 | -1,
): SwingPath {
  const dir = j2[1] < j1[1] ? -1 : 1;
  const a = f.swing ? dir * mirror * f.swing.a * strength : 0, b = f.swing ? dir * mirror * f.swing.b * strength : 0;
  if (Math.abs(a) < REST && Math.abs(b) < REST) return plainPath(ctx);
  const ux = j2[0] - j1[0], uy = j2[1] - j1[1], len2 = ux * ux + uy * uy;
  const turn = (x: number, y: number, ox: number, oy: number, t: number): [number, number] => {
    const c = Math.cos(t), s = Math.sin(t);
    return [ox + c * (x - ox) - s * (y - oy), oy + s * (x - ox) + c * (y - oy)];
  };
  const [kx, ky] = turn(j2[0], j2[1], j1[0], j1[1], a);   // tip joint after the base turn
  /** Turn angle of the piece at a local point. */
  const angle = (x: number, y: number): number => {
    const t = ((x - j1[0]) * ux + (y - j1[1]) * uy) / len2;
    return t <= 0 ? 0 : t <= 1 ? a * t : a + (b - a) * Math.min(t - 1, 1);
  };
  const map = (x: number, y: number): [number, number] => {
    const t = ((x - j1[0]) * ux + (y - j1[1]) * uy) / len2;
    if (t <= 1) return turn(x, y, j1[0], j1[1], angle(x, y));
    const [tx, ty] = turn(x, y, j2[0], j2[1], angle(x, y));
    return [tx - j2[0] + kx, ty - j2[1] + ky];
  };
  let lx = 0, ly = 0;
  return {
    moveTo(x, y) { ctx.moveTo(...map(x, y)); lx = x; ly = y; },
    lineTo(x, y) {
      for (let i = 1; i <= SPLIT; i++) ctx.lineTo(...map(lx + ((x - lx) * i) / SPLIT, ly + ((y - ly) * i) / SPLIT));
      lx = x; ly = y;
    },
    quadraticCurveTo(cx, cy, x, y) { ctx.quadraticCurveTo(...map(cx, cy), ...map(x, y)); lx = x; ly = y; },
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) { ctx.bezierCurveTo(...map(c1x, c1y), ...map(c2x, c2y), ...map(x, y)); lx = x; ly = y; },
    at: map,
    rigid(x, y, draw) {
      const [px, py] = map(x, y);
      ctx.save(); ctx.translate(px, py); ctx.rotate(angle(x, y)); ctx.translate(-x, -y);
      draw();
      ctx.restore();
    },
  };
}

/** Swing strength of arms, claws, wings and flippers: they give a little at the shoulder, far less than a tail (1 = medium). */
export const LIMB_SWING = 0.4;
/** Largest angle of a tail on its way down: it lies close to the ground, so it lifts freely but sinks only a little. */
const TAIL_DOWN = 0.18;
/** Swing of a tail at the lower back, for `swingPath`; a small swing passes whole, a large one down runs into `TAIL_DOWN`. */
export function tailSwing(f: PartFrame): Pick<PartFrame, 'swing'> {
  if (!f.swing) return f;
  const soft = (v: number): number => v * f.facing < 0 ? TAIL_DOWN * Math.tanh(v / TAIL_DOWN) : v;
  return { swing: { a: soft(f.swing.a), b: soft(f.swing.b) } };
}
