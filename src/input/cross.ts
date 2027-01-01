/** The cross of four arrows (#3247): what a finger at `x`, `y` px from its middle holds, at size `k` (1 = 100 %). */
export interface CrossState { axis: number; left: boolean; right: boolean; up: boolean; down: boolean }
export const CROSS_IDLE: CrossState = Object.freeze({ axis: 0, left: false, right: false, up: false, down: false });
/** Middle without a direction. */
const DEAD = 14;
/** Share of the way to the finger that points into an arrow; both axes at once make the diagonals. */
const ON = 0.38, OFF = 0.28;
/** Run speed: from this share at the first touch of a side arrow to full at this many px. */
const SLOWEST = 0.4, FULL = 46;

/** `was` holds up and down a little longer, so a thumb at the border does not press twice. */
export function crossRead(x: number, y: number, k: number, was: Pick<CrossState, 'up' | 'down'> = CROSS_IDLE): CrossState {
  const dx = x / k, dy = y / k, r = Math.hypot(dx, dy);
  if (r < DEAD) return CROSS_IDLE;
  const ux = dx / r, uy = dy / r, left = ux < -ON, right = ux > ON;
  return {
    axis: left || right ? Math.sign(dx) * Math.min(1, Math.max(SLOWEST, Math.abs(dx) / FULL)) : 0,
    left, right, up: -uy > (was.up ? OFF : ON), down: uy > (was.down ? OFF : ON),
  };
}
