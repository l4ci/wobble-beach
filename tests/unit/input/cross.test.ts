import { expect, it } from 'vitest';
import { crossDownStep, crossRead, CROSS_IDLE, newDownArm } from '../../../src/input/cross';

it('reads arrows, diagonals and the neutral middle (#3247)', () => {
  expect(crossRead(5, 5, 1)).toBe(CROSS_IDLE);
  expect(crossRead(60, 0, 1)).toMatchObject({ axis: 1, right: true, up: false, down: false });
  expect(crossRead(-40, -40, 1)).toMatchObject({ left: true, up: true, down: false });
  expect(crossRead(0, 50, 1)).toMatchObject({ axis: 0, down: true });
  expect(crossRead(16, 0, 1).axis).toBe(0.4);
});

it('scales with the size of the cross', () => {
  expect(crossRead(20, 0, 1.6)).toBe(CROSS_IDLE);
  expect(crossRead(46 * 0.7, 0, 0.7).axis).toBeCloseTo(1);
});

it('holds up and down a little past the border, so a thumb there does not press twice', () => {
  const at = (was: boolean) => crossRead(50, -17, 1, { up: was, down: false }).up;
  expect([at(false), at(true)]).toEqual([false, true]);
});

/** Presses that count on a path of finger positions from the middle of a cross at 100 %. */
function presses(path: readonly (readonly [number, number])[]): number {
  let arm = newDownArm(), state = CROSS_IDLE, n = 0;
  for (const [x, y] of path) {
    state = crossRead(x, y, 1, state);
    const step = crossDownStep(arm, state, x, y, 1);
    arm = step.arm; if (step.press) n++;
  }
  return n;
}

it('counts no second press on a slide from one lower corner through the middle to the other', () => {
  expect(presses([[-45, 45], [-20, 30], [0, 25], [20, 30], [45, 45]])).toBe(1);
  expect(presses([[-45, 45], [-25, 25], [0, 0], [25, 25], [45, 45]])).toBe(1);
});

it('counts a press again after the neutral middle or off the cross, not after a side arrow', () => {
  expect(presses([[0, 50], [0, 0], [0, 50]])).toBe(2);
  expect(presses([[45, 45], [0, 0], [45, 45]])).toBe(2);
  expect(presses([[0, 50], [130, 0], [0, 50]])).toBe(2);
  expect(presses([[45, 45], [60, 0], [45, 45]])).toBe(1);
});

it('does not jump at the start of a run with the floating cross (#3247)', () => {
  expect(crossRead(10, -11, 1, CROSS_IDLE, true).up).toBe(false);
  expect(crossRead(40, -29, 1, CROSS_IDLE, true).up).toBe(false);
  expect(crossRead(0, -31, 1, CROSS_IDLE, true).up).toBe(true);
  expect(crossRead(0, -16, 1, { up: true, down: false }, true).up).toBe(true);
  expect(crossRead(0, -15, 1, { up: true, down: false }, true).up).toBe(false);
});
