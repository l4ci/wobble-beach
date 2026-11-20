import { describe, expect, it } from 'vitest';
import { activeSeasons } from '../../../src/data/seasons';
import { featuredShop, seasonalShop, shopCategoryItems, shopGroups, shopTabs } from '../../../src/profile/shop';

const winter = activeSeasons(2026, 12, 1), summer = activeSeasons(2026, 7, 1);

describe('seasonalShop', () => {
  it('lists the winter items in winter and nothing in summer', () => {
    const ids = seasonalShop(winter).map(i => i.id);
    expect(ids).toEqual(expect.arrayContaining(['santahat', 'ball:present', 'color:Schneemann']));
    expect(seasonalShop(summer)).toEqual([]);
  });
  it('holds only seasonal items', () => {
    for (const i of seasonalShop(winter)) expect('season' in i && i.season).toBeTruthy();
  });
});

describe('featuredShop', () => {
  it('no longer carries seasonal items: they have their own tab', () => {
    const f = featuredShop(winter);
    expect(f).not.toHaveProperty('onSale');
    for (const i of f.newest?.items ?? []) expect('season' in i && i.season).toBeFalsy();
  });
});

describe('shopTabs seasonal tab', () => {
  it('sits right after Featured while a season has buyable items', () => {
    expect(shopTabs([], winter).slice(0, 2)).toEqual(['featured', 'seasonal']);
  });
  it('is absent out of season', () => {
    expect(shopTabs([], summer)).not.toContain('seasonal');
  });
  it('is absent once every seasonal item is owned', () => {
    const owned = shopGroups(seasonalShop(winter), []).flatMap(g => g.items.map(i => i.id));
    expect(shopTabs(owned, winter)).not.toContain('seasonal');
  });
  it('seasonal items stay in their category tab too', () => {
    expect(shopCategoryItems('ball', winter).map(i => i.id)).toContain('ball:present');
  });
});
