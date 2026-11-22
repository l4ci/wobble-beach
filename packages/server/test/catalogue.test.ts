import { describe, expect, it } from 'vitest';
import { SEASON_IDS } from '../../../src/data/seasons';
import { CATALOGUE_VERSION, ITEMS, FREE_ITEMS, COLOR_ITEMS, cosmeticById } from '../../../src/data/items';
import { BALL_ITEMS } from '../../../src/data/balls';
import { shopCategoryItems, SHOP_CATEGORIES } from '../../../src/profile/shop';
import { catalogueItem, quote } from '../src/catalogue';

// AC-4 (#1344): the server's catalogue is the client's, item for item and price for price, at the current version.
const sold = new Set(SEASON_IDS.flatMap(s => SHOP_CATEGORIES.flatMap(c => shopCategoryItems(c, [s]).map(i => i.id))));

describe('server sale catalogue', () => {
  it('prices every item the client shop sells in any season at its src/data price, for the current version', () => {
    expect(sold.size).toBeGreaterThan(500);
    for (const id of sold) {
      expect(catalogueItem(id)?.price, id).toBe(cosmeticById(id)!.price);
      expect(quote(id, CATALOGUE_VERSION)).toEqual({ kind: 'ok', price: cosmeticById(id)!.price, season: catalogueItem(id)!.season });
    }
  });

  it('quotes nothing the shop does not sell: free items, level rewards, unknown ids', () => {
    const everything = [...ITEMS, ...BALL_ITEMS, ...COLOR_ITEMS].map(i => i.id);
    const unsold = everything.filter(id => !sold.has(id));
    expect(unsold).toEqual(expect.arrayContaining([...FREE_ITEMS]));
    expect(unsold.some(id => id.endsWith(':gold'))).toBe(true);
    for (const id of [...unsold, 'nosuchitem']) expect(quote(id, CATALOGUE_VERSION), id).toEqual({ kind: 'not-for-sale' });
  });

  it('quotes any other version as stale before looking at the item', () => {
    for (const v of [CATALOGUE_VERSION - 1, CATALOGUE_VERSION + 1]) {
      expect(quote('cap:rot', v)).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
      expect(quote('nosuchitem', v)).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
    }
  });
});
