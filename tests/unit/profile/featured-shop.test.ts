import { describe, expect, it } from 'vitest';
import { COLOR_ITEMS, FREE_ITEMS, ITEMS } from '../../../src/data/items';
import { BALL_ITEMS } from '../../../src/data/balls';
import { RELEASES, releaseOf } from '../../../src/data/releases';
import { activeSeasons } from '../../../src/data/seasons';
import { categoryOfItem } from '../../../src/profile/categories';
import { featuredShop, saleCatalogue, seasonalShop, shopGroups } from '../../../src/profile/shop';

const winter = activeSeasons(2026, 12, 1), summer = activeSeasons(2026, 7, 1);
const sellable = [...ITEMS.filter(i => i.level === undefined), ...BALL_ITEMS, ...COLOR_ITEMS].filter(i => !FREE_ITEMS.includes(i.id));

describe('featuredShop', () => {
  it('out of season: the newest permanent release', () => {
    // Expected from the data, not by name: the last RELEASES block that holds a permanent item, with all of its
    // permanent items (variants included). A new item then needs no edit here.
    const permanent = sellable.filter(i => !('season' in i && i.season));
    const newest = [...RELEASES].reverse().find(r => permanent.some(i => releaseOf(i) === r.version));
    const expected = permanent.filter(i => releaseOf(i) === newest?.version).map(i => i.id);
    expect(expected.length).toBeGreaterThan(0);
    const f = featuredShop(summer);
    expect(f.newest?.release).toBe(newest?.version);
    expect(new Set(f.newest?.items.map(i => i.id))).toEqual(new Set(expected));
  });
  it('in season: the newest release stays permanent items only; the seasonal offer is in seasonalShop', () => {
    const f = featuredShop(winter);
    expect(f.newest?.items.some(i => 'season' in i && i.season)).toBe(false);
    expect(seasonalShop(winter).map(i => i.id)).toEqual(expect.arrayContaining(['icingoutfit', 'ball:snowball', 'color:Schneemann']));
  });
});

describe('shopGroups', () => {
  const items = saleCatalogue().filter(i => categoryOfItem(i) === 'eye-line');
  const hearts = items.filter(i => 'part' in i && i.part === 'heartglasses');
  it('groups the variants of a part in one entry, in offer order', () => {
    const groups = shopGroups(items, []);
    expect(groups.find(g => g.part === 'heartglasses')?.items).toEqual(hearts);
    expect(new Set(groups.map(g => g.part)).size).toBe(groups.length);
  });
  it('keeps a part with some variants owned and drops it once every variant is owned', () => {
    expect(shopGroups(items, [hearts[0]!.id]).find(g => g.part === 'heartglasses')?.items).toEqual(hearts);
    expect(shopGroups(items, hearts.map(i => i.id)).some(g => g.part === 'heartglasses')).toBe(false);
  });
  it('an owned colour or ball is a fully bought group of one', () => {
    const colors = COLOR_ITEMS.filter(i => !FREE_ITEMS.includes(i.id) && !i.season), id = colors[0]!.id;
    expect(shopGroups(colors, []).find(g => g.part === id)?.items.map(i => i.id)).toEqual([id]);
    expect(shopGroups(colors, [id]).some(g => g.part === id)).toBe(false);
  });
});
