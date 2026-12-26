import { expect, it } from 'vitest';
import { figureCategory } from '../../../src/game/wardrobe-figure';

// #2934: a tap on a part of the menu figure opens the category of that part. Offsets are world units from the point the figure stands on.
it.each([
  [0, -120, 'head-top'], [0, -75, 'eye-line'], [0, -60, 'mouth'], [0, -46, 'neck'], [0, -20, 'body'], [40, 5, 'body'],
] as const)('a tap at %i, %i opens %s', (dx, dy, category) => {
  expect(figureCategory(dx, dy)).toBe(category);
});
it.each([[60, -40], [-60, -40], [0, 30], [0, -190]])('a tap at %i, %i is beside the figure', (dx, dy) => {
  expect(figureCategory(dx, dy)).toBeNull();
});
