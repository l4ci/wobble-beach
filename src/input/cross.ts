/** The cross of four arrows (#3247): what a finger at `x`, `y` px from its middle holds, at size `k` (1 = 100 %). */
export interface CrossState { axis: number; left: boolean; right: boolean; up: boolean; down: boolean }
export const CROSS_IDLE: CrossState = Object.freeze({ axis: 0, left: false, right: false, up: false, down: false });
/** Middle without a direction. */
const DEAD = 14;
/** Share of the way to the finger that points into an arrow; both axes at once make the diagonals. */
const ON = 0.38, OFF = 0.28;
/** Run speed: from this share at the first touch of a side arrow to full at this many px. */
const SLOWEST = 0.4, FULL = 46;
/** A cross under the finger jumps only this far up, as the floating stick did, so the start of a run never jumps. */
const JUMP_AT = 30.6, JUMP_KEPT = 15.3;

/** `was` holds up and down a little longer, so a thumb at the border does not press twice. */
export function crossRead(x: number, y: number, k: number, was: Pick<CrossState, 'up' | 'down'> = CROSS_IDLE, floating = false): CrossState {
  const dx = x / k, dy = y / k, r = Math.hypot(dx, dy);
  if (r < DEAD) return CROSS_IDLE;
  const ux = dx / r, uy = dy / r, left = ux < -ON, right = ux > ON;
  return {
    axis: left || right ? Math.sign(dx) * Math.min(1, Math.max(SLOWEST, Math.abs(dx) / FULL)) : 0,
    left, right, up: -uy > (was.up ? OFF : ON) && (!floating || -dy > (was.up ? JUMP_KEPT : JUMP_AT)), down: uy > (was.down ? OFF : ON),
  };
}

/** Whether the next down counts as a press of its own (two presses dive). */
export interface DownArm { armed: boolean; side: number }
export const newDownArm = (): DownArm => ({ armed: true, side: 0 });
/** Half the cross and the 10px beside it. */
const REACH = 88;

/**
 * One finger move over the cross. A new press needs the finger to have left down into the neutral middle or off the cross;
 * a way through a side arrow is none. A slide from one lower corner over the middle to the other is none either.
 */
export function crossDownStep(arm: DownArm, state: CrossState, x: number, y: number, k: number): { arm: DownArm; press: boolean } {
  const side = Math.sign(state.axis);
  if (state.down) {
    const across = side !== 0 && side === -arm.side;
    return { arm: { armed: false, side: side || arm.side }, press: arm.armed && !across };
  }
  const free = state === CROSS_IDLE || Math.max(Math.abs(x), Math.abs(y)) / k > REACH;
  return { arm: { armed: arm.armed || free, side: arm.side }, press: false };
}
