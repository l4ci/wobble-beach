import { describe, expect, it } from 'vitest';
import { COLOR_ITEMS, FREE_ITEMS, ITEMS, cosmeticById } from '../../../src/data/items';
import { BALL_ITEMS } from '../../../src/data/balls';
import { RELEASES, releaseOf } from '../../../src/data/releases';
import { activeSeasons } from '../../../src/data/seasons';
import { SHOP_CATEGORIES, featuredShop, shopCategoryItems, shopItems } from '../../../src/profile/shop';

const winter = activeSeasons(2026, 12, 1), summer = activeSeasons(2026, 7, 1);
const sellable = [...ITEMS.filter(i => i.level === undefined), ...BALL_ITEMS, ...COLOR_ITEMS].filter(i => !FREE_ITEMS.includes(i.id));

describe('releases', () => {
  it('records a known release for every sellable item, colour and ball', () => {
    for (const item of sellable) expect(RELEASES.map(r => r.version), item.id).toContain(releaseOf(item));
  });
  it('lists every key once and in ascending release order', () => {
    const keys = RELEASES.flatMap(r => r.added);
    expect(new Set(keys).size).toBe(keys.length);
    const order = RELEASES.map(r => r.version.split('.').map(Number));
    for (let i = 1; i < order.length; i++) expect(order[i]![1]! > order[i - 1]![1]! || order[i]![0]! > order[i - 1]![0]!).toBe(true);
  });
  it('a variant inherits the release of its part', () => {
    expect(releaseOf(cosmeticById('heartglasses:lila')!)).toBe(releaseOf(cosmeticById('heartglasses')!));
  });
});

describe('shopCategoryItems', () => {
  it('uses the wardrobe categories in wardrobe order', () => {
    expect(SHOP_CATEGORIES).toEqual(['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body']);
  });
  it('splits the whole offer across the categories, colours included', () => {
    const all = SHOP_CATEGORIES.flatMap(c => shopCategoryItems(c, summer).map(i => i.id));
    const colors = COLOR_ITEMS.filter(i => !FREE_ITEMS.includes(i.id) && !i.season).map(i => i.id);
    expect(new Set(all)).toEqual(new Set([...shopItems(summer).map(i => i.id), ...colors]));
  });
  it('lists head shapes under hair, as the wardrobe does', () => {
    expect(shopCategoryItems('hair', summer).map(i => i.id)).toEqual(expect.arrayContaining(['plain', 'spiky', 'mohawk']));
  });
});

describe('featuredShop', () => {
  it('out of season: no on-sale section and the newest permanent release', () => {
    const f = featuredShop(summer);
    expect(f.onSale).toEqual([]);
    expect(f.newest?.release).toBe('0.12.0');
    expect(f.newest?.items.map(i => i.id)).toEqual(expect.arrayContaining(['heartglasses', 'ball:disco', 'color:Magenta']));
    expect(f.newest?.items.some(i => i.id.includes(':') && 'slot' in i)).toBe(false);
  });
  it('in season: on-sale lists the seasonal offer with no overlap with newest', () => {
    const f = featuredShop(winter);
    expect(f.onSale.map(i => i.id)).toEqual(expect.arrayContaining(['santahat', 'ball:present', 'color:Schneemann']));
    expect(f.onSale.every(i => 'season' in i && i.season)).toBe(true);
    const sale = new Set(f.onSale.map(i => i.id));
    expect(f.newest?.items.some(i => sale.has(i.id))).toBe(false);
  });
});
