import type { InputFrame } from './types';

/**
 * What counts as a player's input, read from recorded frames. Two rules, both shared by the client and the server's
 * re-simulation (#1078), so a server settlement reads a log the way the client read the live match.
 */

/** Local two-player (#1048): a side that never sent such a frame earns nothing. Held movement or jump, a pressed jump, a stick past 0.1 (the online AFK floor), any drag target; neutral frames do not count. */
export const hasIntent = (f: InputFrame): boolean => f.left || f.right || f.jump || f.jumpPressed || !!f.crouch || !!f.dive || Math.abs(f.axis) >= 0.1 || f.dragX !== null;

/**
 * Sources already zero their own dead zones (stick 0.15, tilt degrees), so a non-zero axis is past one. What is left is
 * noise hovering at the edge: a stick must reach AXIS_ON to count, then stays active until it falls below AXIS_OFF.
 */
const AXIS_ON = 0.1, AXIS_OFF = 0.02;
/** A held finger jitters by a pixel or two; a drag counts when its target moved this far from the last counted one. */
const DRAG_MOVE = 4;

/** The per-side memory of the online AFK rule: the stick hysteresis and the last drag target that counted. */
export interface IntentState { axisOn: [boolean, boolean]; drag: [number | null, number | null] }
export const createIntent = (): IntentState => ({ axisOn: [false, false], drag: [null, null] });

/** Online AFK rule: held movement or jump counts, also against a wall; neutral frames, analog noise and a drag target that stays put do not. */
export function intentional(s: IntentState, side: 0 | 1, f: InputFrame): boolean {
  const a = Math.abs(f.axis);
  s.axisOn[side] = a >= AXIS_ON || (s.axisOn[side] && a >= AXIS_OFF);
  let drag = false;
  const last = s.drag[side];
  if (f.dragX === null) s.drag[side] = null;
  else if (last === null || Math.abs(f.dragX - last) >= DRAG_MOVE) { drag = true; s.drag[side] = f.dragX; }
  return f.left || f.right || f.jump || f.jumpPressed || s.axisOn[side] || drag;
}
