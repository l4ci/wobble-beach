import { describe, expect, it } from 'vitest';
import { activeSeasons } from '../../../src/data/seasons';
import { featuredShop, seasonalShop } from '../../../src/profile/shop';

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
