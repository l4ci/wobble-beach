import type { PartFrame } from './types';

/**
 * Render-side spring of one character's loose pieces (#2302), stepped once per match tick by the host.
 * `a` is the base joint, `b` the tip, which follows `a` with a delay (two-joint bend, variant C).
 * Both are world angles in canvas rotation sense: positive turns a hanging tip towards −x. `va`/`vb` are
 * per-tick velocities; `prevA`/`prevB` the angles of the previous tick, blended with the frame alpha.
 * No random source and no sim state: equal input gives equal angles.
 */
export interface SwingState { a: number; b: number; va: number; vb: number; prevA: number; prevB: number }
/** Maps a local point of a loose piece: `seg` 0 = fixed, 1 = below the base joint, 2 = below the tip joint. */
export type Bend = (x: number, y: number, seg: 0 | 1 | 2) => [number, number];

/** Medium strength: angle per px/tick of sideways movement, and of vertical movement (falling lifts a piece at the back). */
const DRAG = 0.065, LIFT = 0.03, MAX = 0.6;
/** Base spring (stiffness, damping) and tip spring; the tip settles at `TIP` times the base angle, so the piece curls. */
const K_A = 0.12, C_A = 0.42, K_B = 0.2, C_B = 0.5, TIP = 1.3;
/** Angular velocity a ball hit adds to the hitter's base joint, against the ball's flight. */
const HIT = 0.06;
/** Steady deflection while running at full speed or falling fast: the contact sheet's "swing" tiles. */
export const SWING_FULL = { a: MAX, b: MAX * TIP } as const;

const clamp = (v: number): number => Math.max(-MAX, Math.min(MAX, v));

export const newSwing = (): SwingState => ({ a: 0, b: 0, va: 0, vb: 0, prevA: 0, prevB: 0 });

/** Back to rest at once: a seek, a new match or a teleport must not fling the pieces. */
export function resetSwing(s: SwingState): void { Object.assign(s, newSwing()); }

/** No tick passed (pause): keep the pose and stop blending. */
export function holdSwing(s: SwingState): void { s.prevA = s.a; s.prevB = s.b; }

/** One match tick. `dx`/`dy` is the drawn blob movement over the tick; a piece trails behind it on either court side. */
export function stepSwing(s: SwingState, dx: number, dy: number, facing: 1 | -1): void {
  s.prevA = s.a; s.prevB = s.b;
  const target = clamp(DRAG * dx + LIFT * facing * dy);
  s.va += -K_A * (s.a - target) - C_A * s.va; s.a += s.va;
  s.vb += -K_B * (s.b - TIP * s.a) - C_B * s.vb; s.b += s.vb;
}

/** A ball hit jolts the hitter; the next steps swing it out. */
export function kickSwing(s: SwingState, ballVx: number): void { s.va -= Math.sign(ballVx) * HIT; }

/** Angles to draw between the previous and the current tick. */
export function swingAt(s: SwingState, alpha: number): { a: number; b: number } {
  return { a: s.prevA + (s.a - s.prevA) * alpha, b: s.prevB + (s.b - s.prevB) * alpha };
}

const IDENTITY: Bend = (x, y) => [x, y];
/** Below this angle a piece counts as at rest and draws exactly its rest path. */
const REST = 1e-4;

/**
 * Point mapper for a loose piece hinged at `j1` (base) and `j2` (tip joint), both in the part's local frame.
 * `strength` scales the swing (1 = medium). `mirror` is the x sign of the frame the piece is drawn in
 * (`ctx.scale(mirror, 1)` inside the body transform), so world angles turn the right way on both court sides.
 * Without `f.swing` (thumbnails, catalog images, menus) or at rest every point maps to itself.
 */
export function bend(f: PartFrame, j1: readonly [number, number], j2: readonly [number, number], strength: number, mirror: 1 | -1): Bend {
  if (!f.swing) return IDENTITY;
  const a = mirror * f.swing.a * strength, b = mirror * f.swing.b * strength;
  if (Math.abs(a) < REST && Math.abs(b) < REST) return IDENTITY;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  const turn = (x: number, y: number, ox: number, oy: number, c: number, s: number): [number, number] =>
    [ox + c * (x - ox) - s * (y - oy), oy + s * (x - ox) + c * (y - oy)];
  const [kx, ky] = turn(j2[0], j2[1], j1[0], j1[1], ca, sa);   // tip joint after the base turn
  return (x, y, seg) => {
    if (seg === 0) return [x, y];
    if (seg === 1) return turn(x, y, j1[0], j1[1], ca, sa);
    const [tx, ty] = turn(x, y, j2[0], j2[1], cb, sb);
    return [tx - j2[0] + kx, ty - j2[1] + ky];
  };
}

/** Vertex of a loose piece's outline: local point, segment, and `true` for a vertex that exists only to hinge (it lies on a straight edge at rest). */
export type PieceVertex = readonly [x: number, y: number, seg: 0 | 1 | 2, hinge?: boolean];

/** Traces a loose piece as one closed path (no seams between segments). At rest the hinge vertices are left out, so the part draws exactly its old path. */
export function tracePiece(ctx: CanvasRenderingContext2D, at: Bend, outline: readonly PieceVertex[]): void {
  const rest = at === IDENTITY;
  ctx.beginPath();
  let first = true;
  for (const [x, y, seg, hinge] of outline) {
    if (rest && hinge) continue;
    const [px, py] = at(x, y, seg);
    if (first) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    first = false;
  }
  ctx.closePath();
}
