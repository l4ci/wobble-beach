import { expect, it } from 'vitest';
import { crossRead, CROSS_IDLE } from '../../../src/input/cross';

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
