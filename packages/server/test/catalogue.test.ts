import { describe, expect, it } from 'vitest';
import { SEASON_IDS, activeSeasons } from '../../../src/data/seasons';
import { COSMETIC_SETS, type CosmeticSet } from '../../../src/data/cosmetic-sets';
import { setOffer } from '../../../src/profile/cosmetic-sets';
import { CATALOGUE_VERSION, ITEMS, FREE_ITEMS, COLOR_ITEMS, cosmeticById } from '../../../src/data/items';
import { BALL_ITEMS } from '../../../src/data/balls';
import { shopCategoryItems, SHOP_CATEGORIES } from '../../../src/profile/shop';
import { catalogueItem, quote, quoteSet } from '../src/catalogue';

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

// #1433: a set is priced on the server with the client's own rule, from the same versioned catalogue.
describe('server set quote', () => {
  const winter = activeSeasons(2026, 12, 1);
  const owning = (set: CosmeticSet) => [[], [set.items[0]!], set.items.slice(1)] as const;

  it('prices every set like the client shop, for any owned subset of its parts', () => {
    expect(COSMETIC_SETS.length).toBeGreaterThan(0);
    for (const set of COSMETIC_SETS) for (const owned of owning(set)) {
      const offer = setOffer(owned, set, winter);
      expect(quoteSet(set.id, owned, CATALOGUE_VERSION), `${set.id} owning ${owned.join()}`).toEqual({ kind: 'ok', price: offer.price, missing: offer.missing, seasons: ['winter'] });
    }
  });

  it('quotes a complete set at nothing to add', () => {
    const set = COSMETIC_SETS[0]!;
    expect(quoteSet(set.id, set.items, CATALOGUE_VERSION)).toMatchObject({ kind: 'ok', price: 0, missing: [] });
  });

  it('quotes an unknown set as not for sale and any other version as stale', () => {
    expect(quoteSet('nosuchset', [], CATALOGUE_VERSION)).toEqual({ kind: 'not-for-sale' });
    for (const v of [CATALOGUE_VERSION - 1, CATALOGUE_VERSION + 1]) expect(quoteSet(COSMETIC_SETS[0]!.id, [], v)).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
  });
});
