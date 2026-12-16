/** Which of the four aim buttons are down. */
export interface AimButtons { up: boolean; down: boolean; left: boolean; right: boolean }

/** Reaction-wheel aim from four direction buttons, one rule for keys and the D-pad (#2470).
 *  Up or down alone points at a slot, a diagonal is scaled to length 1. Left or right alone
 *  points at the seam between two slots: no aim. */
export function buttonAim(b: Readonly<AimButtons>): { x: number; y: number } {
  const x = +b.right - +b.left, y = +b.down - +b.up;
  return y === 0 ? { x: 0, y: 0 } : { x: x * Math.SQRT1_2, y: y * (x === 0 ? 1 : Math.SQRT1_2) };
}
