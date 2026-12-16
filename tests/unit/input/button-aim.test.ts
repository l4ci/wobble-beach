import { describe, expect, it } from 'vitest';
import { buttonAim, type AimButtons } from '../../../src/input/button-aim';
import { aimToSlot } from '../../../src/game/reactions';

const press = (...dirs: (keyof AimButtons)[]): AimButtons =>
  ({ up: dirs.includes('up'), down: dirs.includes('down'), left: dirs.includes('left'), right: dirs.includes('right') });
const slot = (b: AimButtons) => { const a = buttonAim(b); return aimToSlot(a.x, a.y); };

describe('buttonAim (#2470)', () => {
  it('aims up, down and the four diagonals', () => {
    expect(slot(press('up'))).toBe(0);
    expect(slot(press('up', 'right'))).toBe(1);
    expect(slot(press('down', 'right'))).toBe(2);
    expect(slot(press('down'))).toBe(3);
    expect(slot(press('down', 'left'))).toBe(4);
    expect(slot(press('up', 'left'))).toBe(5);
  });
  it('left or right alone points at a seam: no aim', () => {
    expect(buttonAim(press('left'))).toEqual({ x: 0, y: 0 });
    expect(buttonAim(press('right'))).toEqual({ x: 0, y: 0 });
    expect(buttonAim(press('left', 'right'))).toEqual({ x: 0, y: 0 });
  });
  it('opposite buttons cancel', () => {
    expect(buttonAim(press())).toEqual({ x: 0, y: 0 });
    expect(buttonAim(press('up', 'down'))).toEqual({ x: 0, y: 0 });
    expect(buttonAim(press('up', 'down', 'right'))).toEqual({ x: 0, y: 0 });
    expect(buttonAim(press('up', 'left', 'right'))).toEqual({ x: 0, y: -1 });
  });
  it('every aim has length 1 or 0', () => {
    for (const b of [press('up'), press('down', 'left'), press('up', 'right')]) {
      const a = buttonAim(b);
      expect(Math.hypot(a.x, a.y)).toBeCloseTo(1);
    }
  });
});
