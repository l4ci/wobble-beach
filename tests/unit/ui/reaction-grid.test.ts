import { describe, expect, it } from 'vitest';
import type { Box, Screen } from '../../../src/config/touch-layout';
import { placeReactionGrid } from '../../../src/ui/components/reaction-grid-place';

const button = (left: number, top: number, size = 48): Box => ({ left, top, width: size, height: size });
const upright: Screen = { w: 390, h: 844, inset: { l: 0, r: 0, t: 47, b: 34 } };
const sideways: Screen = { w: 844, h: 390, inset: { l: 47, r: 47, t: 0, b: 21 } };
const menu: Box = { left: 346, top: 59, width: 32, height: 32 };
const narrow = { width: 100, height: 152 }, wide = { width: 152, height: 100 };

function inside(at: { left: number; top: number }, size: typeof wide, s: Screen): boolean {
  return at.left >= s.inset.l + 6 && at.top >= s.inset.t + 6 && at.left + size.width <= s.w - s.inset.r - 6 && at.top + size.height <= s.h - s.inset.b - 6;
}
const free = (at: { left: number; top: number }, size: typeof wide, b: Box): boolean =>
  at.left >= b.left + b.width || at.left + size.width <= b.left || at.top >= b.top + b.height || at.top + size.height <= b.top;

describe('the reaction picker beside a moved button (#3247)', () => {
  it('opens down and left from the standard place', () => {
    expect(placeReactionGrid(button(318, 103), narrow, upright, [])).toEqual({ left: 266, top: 159 });
  });

  it.each([
    ['upright', upright, narrow], ['sideways', sideways, wide],
  ] as const)('keeps all six on the screen and clear of the button and Menu, %s', (_, screen, size) => {
    for (const k of [48, 76.8]) for (let x = screen.inset.l; x <= screen.w - screen.inset.r - k; x += 13) for (let y = screen.inset.t; y <= screen.h - screen.inset.b - k; y += 13) {
      const b = button(x, y, k), at = placeReactionGrid(b, size, screen, [menu]);
      expect(inside(at, size, screen), `${x},${y}`).toBe(true);
      expect(free(at, size, b), `on the button at ${x},${y}`).toBe(true);
      expect(free(at, size, menu), `on Menu at ${x},${y}`).toBe(true);
    }
  });
});
