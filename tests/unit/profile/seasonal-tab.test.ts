import { describe, expect, it } from 'vitest';
import { activeSeasons } from '../../../src/data/seasons';
import { featuredShop, seasonalShop, shopGroups, shopTabs } from '../../../src/profile/shop';

const winter = activeSeasons(2026, 12, 1), summer = activeSeasons(2026, 7, 1);

describe('seasonalShop', () => {
  it('lists the winter items in winter and only those of summer in summer', () => {
    const ids = seasonalShop(winter).map(i => i.id);
    expect(ids).toEqual(expect.arrayContaining(['icingoutfit', 'ball:snowball', 'color:Schneemann']));
    expect(seasonalShop(summer).map(i => 'season' in i && i.season)).toEqual(seasonalShop(summer).map(() => 'summer'));
    expect(seasonalShop(summer).map(i => i.id)).toContain('ball:palm');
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
  it('sits right after New while a season has buyable items', () => {
    expect(shopTabs([], winter).slice(0, 2)).toEqual(['featured', 'seasonal:winter']);
  });
  it('is absent out of season', () => {
    expect(shopTabs([], summer)).not.toContain('seasonal:winter');
  });
  it('stays while its season is active, even when every seasonal item is owned', () => {
    const owned = shopGroups(seasonalShop(winter), []).flatMap(g => g.items.map(i => i.id));
    expect(shopTabs(owned, winter)).toContain('seasonal:winter');
  });
});

describe('season tab grouping (#2079)', () => {
  const items = seasonalShop(['winter']), all = shopGroups(items, []), first = all[0]!, owned = first.items.map(i => i.id);
  it('without keepOwned a fully owned part leaves the tab; a part with a colour left stays whole', () => {
    expect(shopGroups(items, owned).map(g => g.part)).toEqual(all.slice(1).map(g => g.part));
    if (owned.length > 1) expect(shopGroups(items, owned.slice(1)).find(g => g.part === first.part)?.items).toEqual(first.items);
    expect(shopGroups(items, items.map(i => i.id))).toEqual([]);
  });
  it('with keepOwned every part stays in shop order, owned or not', () => {
    expect(shopGroups(items, owned, true)).toEqual(all);
    expect(shopGroups(items, items.map(i => i.id), true)).toEqual(all);
  });
});
