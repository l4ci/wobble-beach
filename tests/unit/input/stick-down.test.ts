import { describe, expect, it } from 'vitest';
import { DOWN_OFF, DOWN_ON, newStickDown, stickDownStep } from '../../../src/input/stick-down';

/** Moves the finger through `points` (`[x, y, ms]`) and tells how many dives started and whether the wobble crouches at the end. */
function drag(points: readonly (readonly [number, number, number])[]): { dives: number; crouch: boolean } {
  const s = newStickDown(0); let dives = 0;
  for (const [x, y, t] of points) if (stickDownStep(s, x, y, t)) dives++;
  return { dives, crouch: s.on };
}

describe('stickDownStep (#2982): crouch and dive with the stick alone', () => {
  it('straight down crouches and never dives', () => {
    expect(drag([[0, 12, 16], [2, 24, 32], [3, 40, 48], [3, 44, 64]])).toEqual({ dives: 0, crouch: true });
  });
  it('a quick push into a lower corner is one dive', () => {
    expect(drag([[14, 14, 16], [28, 30, 32], [40, 42, 48], [44, 44, 64], [44, 45, 80]])).toEqual({ dives: 1, crouch: true });
    expect(drag([[-14, 14, 16], [-28, 30, 32], [-40, 42, 48]]).dives).toBe(1);
  });
  it('a slow way into the corner only crouches', () => {
    expect(drag([[10, 10, 100], [20, 18, 250], [30, 26, 400], [40, 40, 600]])).toEqual({ dives: 0, crouch: true });
  });
  it('running sideways is neither', () => {
    expect(drag([[20, 2, 16], [45, 5, 32], [50, 8, 300]])).toEqual({ dives: 0, crouch: false });
  });
  it('small movements around the threshold do not end the crouch', () => {
    expect(DOWN_OFF).toBeLessThan(DOWN_ON);
    expect(drag([[0, 40, 50], [0, DOWN_ON - 4, 80]]).crouch).toBe(true);
    expect(drag([[0, 40, 50], [0, 4, 80]]).crouch).toBe(false);
  });
  it('a second dive needs a new push from the middle', () => {
    const push = (t: number) => [[14, 14, t], [30, 32, t + 16], [42, 44, t + 32]] as const;
    expect(drag([...push(16), [0, 0, 200], ...push(260)]).dives).toBe(2);
  });
});
