import { afterEach, expect, it, vi } from 'vitest';
import { CATALOGUE_VERSION } from '@wobble/shared/match';
import { COSMETIC_SETS, SET_DISCOUNT_PERCENT } from '../../../src/data/cosmetic-sets';
import { catalogueVersionOf, saleCatalogue, type SaleTable } from '../../../src/profile/shop';

// The server refuses a purchase quoted from another catalogue version (#1344). The version is derived from the sale table
// (#1949), so a change to what the shop sells, at what price, in which season, or to a set or the set discount (#1433)
// changes it without a hand edit.
afterEach(() => { vi.doUnmock('../../../src/data/cosmetic-sets'); vi.resetModules(); });

it('changes the catalogue version when the sale table changes, with no hand edit', async () => {
  vi.resetModules();
  vi.doMock('../../../src/data/cosmetic-sets', async orig => ({ ...await orig<object>(), SET_DISCOUNT_PERCENT: SET_DISCOUNT_PERCENT + 5 }));
  const changed = (await import('@wobble/shared/match')).CATALOGUE_VERSION;
  expect(changed).not.toBe(CATALOGUE_VERSION);
});

it('names another version for every kind of sale-table change, inside the wire range of quoteVersion', () => {
  const table: SaleTable = { items: saleCatalogue(), sets: COSMETIC_SETS, setDiscountPercent: SET_DISCOUNT_PERCENT };
  const [item, ...rest] = table.items, [set, ...sets] = table.sets;
  const changed: SaleTable[] = [
    { ...table, items: [{ ...item!, price: item!.price + 10 }, ...rest] },
    { ...table, items: [{ ...item!, season: 'halloween' }, ...rest] },
    { ...table, items: rest },
    { ...table, sets: [{ ...set!, items: set!.items.slice(1) }, ...sets] },
    { ...table, setDiscountPercent: SET_DISCOUNT_PERCENT + 5 },
  ];
  const versions = [CATALOGUE_VERSION, ...changed.map(catalogueVersionOf)];
  expect(new Set(versions).size).toBe(versions.length);
  for (const v of versions) expect(Number.isInteger(v) && v >= 0 && v <= 1_000_000, String(v)).toBe(true);
});
