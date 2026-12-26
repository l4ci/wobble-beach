import type { CosmeticCategory } from '../profile/categories';

/** Lower edge of each zone of the menu figure, in world units above (negative) the point it stands on, from the top down. */
const ZONES: readonly (readonly [bottom: number, category: CosmeticCategory])[] = [
  [-84, 'head-top'], [-66, 'eye-line'], [-53, 'mouth'], [-42, 'neck'], [14, 'body'],
];
const HALF_WIDTH = 46, TOP = -175;

/** The wardrobe category of the figure's part at an offset from its standing point (#2934); null beside the figure. */
export function figureCategory(dx: number, dy: number): CosmeticCategory | null {
  if (Math.abs(dx) > HALF_WIDTH || dy < TOP) return null;
  return ZONES.find(([bottom]) => dy < bottom)?.[1] ?? null;
}
