import { describe, expect, it, vi } from 'vitest';
import { BALL_ITEMS } from '../../../src/data/balls';
import type { SeasonId } from '../../../src/data/seasons';
import { shopItems } from '../../../src/profile/shop';
import { tilesFor } from '../../../src/ui/screens/inventory';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));

/** Every seasonal ball with its season, from the ball records (#1431); `cosmetic-records.test.ts` checks the seasons against the records. */
const SEASONAL_BALLS = BALL_ITEMS.flatMap(item => (item.season ? [[item.id, item.season] as const] : []));

const sold = (id: string, seasons: readonly SeasonId[]) => shopItems(seasons).some(item => item.id === id);
const wardrobe = (inventory: string[]) => tilesFor('ball', { skin: { id: 'bumps', parts: [] }, inventory }).map(tile => tile.part);

describe('seasonal balls (#1236)', () => {
  it('finds seasonal balls in the records', () => {
    expect(SEASONAL_BALLS.length).toBeGreaterThan(0);
  });
  it.each(SEASONAL_BALLS)('%s is sold only in %s and hidden in the wardrobe until owned', (id, season) => {
    expect(sold(id, [])).toBe(false);
    expect(sold(id, [season])).toBe(true);
    expect(wardrobe([])).not.toContain(id);
    expect(wardrobe([id])).toContain(id);
  });
});
