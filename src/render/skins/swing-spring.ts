import { isMatchPresent } from '../../sim/phase-class';
/**
 * Render-side spring of one character's loose pieces (#2302), stepped once per match tick by the host
 * (`app/frame.ts`). The part-side helpers live in `swing.ts`, so the lazily loaded part chunks and the
 * frame share no module (a shared one becomes its own chunk that every screen preloads).
 * `a` is the base joint, `b` the tip, which follows `a` with a delay (two-joint bend, variant C).
 * Both are world angles in canvas rotation sense: positive turns a hanging tip towards −x. `va`/`vb` are
 * per-tick velocities; `prevA`/`prevB` the angles of the previous tick, blended with the frame alpha.
 * No random source and no sim state: equal input gives equal angles.
 */
export interface SwingState { a: number; b: number; va: number; vb: number; prevA: number; prevB: number }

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

/** What the springs do on one frame tick (#2302). */
export type SwingTick = 'step' | 'hold' | 'reset';

/**
 * The choice per frame tick. Outside a match (menu, bracket) the pieces rest, so a figure never keeps a bent pose from
 * a match it left. A continuous move of the drawn blobs steps the springs. A tick that shows the same match object at
 * the same frame is a pause and holds the pose; any other break (new match, seek, teleport, dropped correction) resets.
 */
export function swingTick(t: { moved: boolean; sameSource: boolean; sameFrame: boolean; phase: string }): SwingTick {
  if (!isMatchPresent(t.phase)) return 'reset';
  if (t.moved) return 'step';
  return t.sameSource && t.sameFrame ? 'hold' : 'reset';
}
