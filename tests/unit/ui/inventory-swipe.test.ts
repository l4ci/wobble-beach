import { describe, expect, it } from 'vitest';
import { SWIPE_MIN_PX, swipeCategory, swipeStep } from '../../../src/ui/screens/inventory-model';

// #1556: a sideways touch or pen swipe on the item grid changes the category; scrolls, mouse drags and the ends do not.
describe('swipeStep', () => {
  const grid = { dx: -80, dy: 10, pointerType: 'touch', onGrid: true } as const;
  it('a swipe to the left goes to the next category, to the right to the previous one', () => {
    expect(swipeStep(grid)).toBe(1);
    expect(swipeStep({ ...grid, dx: 80 })).toBe(-1);
  });
  it('a pen counts like a finger; a mouse drag does nothing', () => {
    expect(swipeStep({ ...grid, pointerType: 'pen' })).toBe(1);
    expect(swipeStep({ ...grid, pointerType: 'mouse' })).toBe(0);
  });
  it(`needs at least ${SWIPE_MIN_PX} px sideways`, () => {
    expect(swipeStep({ ...grid, dx: -(SWIPE_MIN_PX - 1), dy: 0 })).toBe(0);
    expect(swipeStep({ ...grid, dx: -SWIPE_MIN_PX, dy: 0 })).toBe(1);
  });
  it('a vertical scroll or a diagonal under 2:1 does not count', () => {
    expect(swipeStep({ ...grid, dx: -10, dy: 200 })).toBe(0);
    expect(swipeStep({ ...grid, dx: -100, dy: 51 })).toBe(0);
    expect(swipeStep({ ...grid, dx: -100, dy: -50 })).toBe(1);
  });
  it('a swipe that starts outside the grid (colour strip, category row) only scrolls that row', () => {
    expect(swipeStep({ ...grid, onGrid: false })).toBe(0);
  });
});

describe('swipeCategory', () => {
  const tabs = ['color', 'ball', 'hair'] as const;
  it('moves one category, without wrapping at the ends', () => {
    expect(swipeCategory(tabs, 'ball', 1)).toBe('hair');
    expect(swipeCategory(tabs, 'ball', -1)).toBe('color');
    expect(swipeCategory(tabs, 'hair', 1)).toBeNull();
    expect(swipeCategory(tabs, 'color', -1)).toBeNull();
    expect(swipeCategory(tabs, 'ball', 0)).toBeNull();
  });
});
