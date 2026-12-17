import { describe, expect, it } from 'vitest';
import { hasBoughtItem } from '../../../src/profile/shop';
import { FREE_ITEMS, itemById } from '../../../src/data/items';
import { MILESTONE_ITEMS } from '../../../src/data/level-rewards';

// #2404: the wardrobe hides its earn-gold hint once a profile has bought an item.
describe('hasBoughtItem', () => {
  it('is false for a fresh profile: no items, or only the always-owned free items', () => {
    expect(hasBoughtItem([])).toBe(false);
    expect(hasBoughtItem(FREE_ITEMS)).toBe(false);
  });

  it('is false for milestone rewards, which the shop never sells', () => {
    expect(hasBoughtItem([...FREE_ITEMS, ...Object.values(MILESTONE_ITEMS)])).toBe(false);
  });

  it('ignores unknown ids', () => {
    expect(hasBoughtItem(['no-such-item'])).toBe(false);
  });

  it('is true once the profile owns one sold part, colour or ball', () => {
    expect(itemById('cap')!.price).toBeGreaterThan(0);
    expect(hasBoughtItem([...FREE_ITEMS, 'cap'])).toBe(true);
    expect(hasBoughtItem(['color:Schwarz'])).toBe(true);
    expect(hasBoughtItem(['ball:pizza'])).toBe(true);
  });
});
