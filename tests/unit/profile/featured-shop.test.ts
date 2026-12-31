import { describe, expect, it } from 'vitest';
import { COLOR_ITEMS, FREE_ITEMS, ITEMS } from '../../../src/data/items';
import { BALL_ITEMS } from '../../../src/data/balls';
import { RELEASES, releaseOf } from '../../../src/data/releases';
import { activeSeasons } from '../../../src/data/seasons';
import { featuredShop, seasonalShop } from '../../../src/profile/shop';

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
