import { describe, expect, it } from 'vitest';
import { cutButtonHeight } from '../../../src/ui/components/category-nav';

// #2934: a column that does not show every category ends in a half button, so a player sees that it goes on.
const GAP = 4, ABOVE = 3, BELOW = 8;
const needs = (count: number) => ABOVE + count * (44 + GAP) - GAP + BELOW;

describe('cutButtonHeight', () => {
  it('keeps 44px while every button fits, to the pixel', () => {
    for (const count of [11, 12]) expect(cutButtonHeight(needs(count), count)).toBe(44);
  });
  it('shows whole buttons and half of the next at every height where they do not all fit', () => {
    for (let height = 72; height < needs(12); height++) {
      const button = cutButtonHeight(height, 12), shown = (height - ABOVE) / (button + GAP), part = (shown % 1) * (button + GAP) / button;
      expect(button, `${height}px`).toBeGreaterThanOrEqual(44);
      expect(part, `${height}px`).toBeCloseTo(.5, 1);
    }
  });
});
