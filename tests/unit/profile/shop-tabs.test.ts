import { describe, expect, it } from 'vitest';
import { activeSeasons } from '../../../src/data/seasons';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { featuredShop, nextShopTab, saleCatalogue, shopGroups, shopTabs, type ShopTabId } from '../../../src/profile/shop';

const winter = activeSeasons(2026, 12, 1), summer = activeSeasons(2026, 7, 1);
/** Every item the shop sells in some season plus every set part: a profile that owns the whole offer. */
const everything = [...new Set([...saleCatalogue().map(i => i.id), ...COSMETIC_SETS.flatMap(s => s.items)])];

describe('shopTabs (#1684: New, Seasonal and Sets only)', () => {
  it('lists New and Sets outside a season, New, Seasonal and Sets in winter', () => {
    expect(shopTabs([], summer, undefined, COSMETIC_SETS)).toEqual(['featured', 'sets']);
    expect(shopTabs([], winter, undefined, COSMETIC_SETS)).toEqual(['featured', 'seasonal:winter', 'sets']);
  });
  it('has no category tab, whatever is owned', () => {
    for (const owned of [[], ['cap:rot'], everything]) for (const seasons of [summer, winter]) {
      for (const tab of shopTabs(owned, seasons, undefined, COSMETIC_SETS)) expect(['featured', 'seasonal:winter', 'sets']).toContain(tab);
    }
  });
  it('keeps the New tab when everything is owned, so the shop never opens empty (AC-4)', () => {
    expect(shopTabs(everything, winter, undefined, COSMETIC_SETS)).toEqual(['featured', 'seasonal:winter']);
    expect(shopTabs(everything, summer)).toEqual(['featured']);
  });
});

describe('New tab groups', () => {
  it('keeps fully owned parts of the newest release, so owned items stay listed and marked', () => {
    const items = featuredShop(summer).newest!.items, ids = items.map(i => i.id);
    expect(shopGroups(items, ids, true).flatMap(g => g.items.map(i => i.id))).toEqual(ids);
    expect(shopGroups(items, ids)).toEqual([]);
  });
});

describe('nextShopTab', () => {
  const visible: ShopTabId[] = ['featured', 'seasonal:winter', 'sets'];
  it('keeps a tab that is still visible', () => expect(nextShopTab('sets', visible)).toBe('sets'));
  it('moves to the next visible tab after an emptied one', () => expect(nextShopTab('seasonal:winter', ['featured', 'sets'])).toBe('sets'));
  it('moves to the previous visible tab when the emptied one was the last', () => expect(nextShopTab('sets', ['featured'])).toBe('featured'));
  it('is null when nothing is left', () => expect(nextShopTab('sets', [])).toBeNull());
});

it('has one tab per active season in its given order, even when every item is owned', () => {
  expect(shopTabs(everything, ['christmas', 'winter'], undefined, COSMETIC_SETS)).toEqual(['featured', 'seasonal:christmas', 'seasonal:winter']);
});
