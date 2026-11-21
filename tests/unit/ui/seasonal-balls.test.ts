import { describe, expect, it, vi } from 'vitest';
import { BALL_ITEMS, ballById } from '../../../src/data/balls';
import type { SeasonId } from '../../../src/data/seasons';
import { shopItems } from '../../../src/profile/shop';
import { tilesFor } from '../../../src/ui/screens/inventory';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));

/** Every seasonal ball with its season, in catalogue order; a new seasonal ball adds its row here. */
const SEASONAL_BALLS: readonly (readonly [string, SeasonId])[] = [
  ['ball:present', 'winter'],
  ['ball:easteregg', 'easter'],
  ['ball:sun', 'midsummer'],
  ['ball:pumpkin', 'halloween'],
  ['ball:icecrystal', 'winter'],
  ['ball:snowball', 'winter'],
];

const sold = (id: string, seasons: readonly SeasonId[]) => shopItems(seasons).some(item => item.id === id);
const wardrobe = (inventory: string[]) => tilesFor('ball', { skin: { id: 'bumps', parts: [] }, inventory }).map(tile => tile.part);

describe('seasonal balls (#1236)', () => {
  it.each(SEASONAL_BALLS)('%s is sold only in %s and hidden in the wardrobe until owned', (id, season) => {
    expect(ballById(id)?.season).toBe(season);
    expect(sold(id, [])).toBe(false);
    expect(sold(id, [season])).toBe(true);
    expect(wardrobe([])).not.toContain(id);
    expect(wardrobe([id])).toContain(id);
  });
  it('lists every seasonal ball and no permanent one', () => {
    expect(BALL_ITEMS.filter(item => item.season).map(item => item.id)).toEqual(SEASONAL_BALLS.map(([id]) => id));
  });
});
