import { describe, expect, it } from 'vitest';
import { SEASON_IDS } from '../../../src/data/seasons';
import { COSMETIC_SETS, type CosmeticSet } from '../../../src/data/cosmetic-sets';
import { setOffer } from '../../../src/profile/cosmetic-sets';
import { CATALOGUE_VERSION, ITEMS, FREE_ITEMS, COLOR_ITEMS, cosmeticById } from '../../../src/data/items';
import { BALL_ITEMS } from '../../../src/data/balls';
import { buySet, shopCategoryItems, SHOP_CATEGORIES } from '../../../src/profile/shop';
import type { Profile, ProfileStats } from '../../../src/config/types';
import { catalogueItem, quote, quoteSet, setOfItem, splitSetPrice } from '../src/catalogue';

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

  it('quotes the entry eye at version 11 (the #1730 Ice cream seller set, after the animal sets of version 10) and refuses a version-10 quote', () => {
    expect(CATALOGUE_VERSION).toBe(11);
    expect(quote('roundeyes:blau', 11)).toEqual({ kind: 'ok', price: 20, season: undefined });
    expect(quote('roundeyes:blau', 10)).toEqual({ kind: 'stale', version: 11 });
    expect(quoteSet('knight', [], 10)).toEqual({ kind: 'stale', version: 11 });
    // A client still on version 10 has no Ice cream seller card and no seller items; a quote from version 10 is refused, not booked.
    expect(quote('sellerhat', 10)).toEqual({ kind: 'stale', version: 11 });
    expect(quoteSet('icecream', [], 10)).toEqual({ kind: 'stale', version: 11 });
    expect(quoteSet('icecream', [], 11)).toMatchObject({ kind: 'ok', missing: ['sellerhat', 'stripedapron', 'icecreamcone'], seasons: [] });
    expect(quote('frogbody', 11)).toEqual({ kind: 'ok', price: 240, season: undefined });
    expect(quoteSet('frog', [], 11)).toMatchObject({ kind: 'ok', missing: ['froghood', 'frogbody'], seasons: [] });
    expect(quoteSet('surfer', [], 11)).toMatchObject({ kind: 'ok', missing: ['surferhair', 'boardshorts', 'shellnecklace'], seasons: [] });
    expect(quoteSet('sandcastle', [], 11)).toMatchObject({ kind: 'ok', missing: ['sandcastlehat', 'bucketspadebelt'], seasons: [] });
    expect(quoteSet('seagull', [], 11)).toMatchObject({ kind: 'ok', missing: ['seagullhood', 'seagullbody'], seasons: [] });
    expect(quoteSet('shark', [], 11)).toMatchObject({ kind: 'ok', missing: ['sharkhood', 'sharkbody'], seasons: [] });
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
  const owning = (set: CosmeticSet) => [[], [set.items[0]!], set.items.slice(1)] as const;

  it('prices every set like the client shop, for any owned subset of its parts', () => {
    expect(COSMETIC_SETS.length).toBeGreaterThan(0);
    for (const set of COSMETIC_SETS) for (const owned of owning(set)) {
      const offer = setOffer(owned, set, SEASON_IDS), seasons = [...new Set(set.items.flatMap(id => catalogueItem(id)!.season ?? []))];
      expect(quoteSet(set.id, owned, CATALOGUE_VERSION), `${set.id} owning ${owned.join()}`).toEqual({ kind: 'ok', price: offer.price, missing: offer.missing, seasons });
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

// #1511 AC-4: the server books a set at what the client's `buySet` charges today, for every owned subset of every set.
describe('server set price against the client buySet', () => {
  const subsets = (items: readonly string[]): string[][] => items.reduce<string[][]>((all, id) => [...all, ...all.map(s => [...s, id])], [[]]);

  it('charges the gold and adds the parts that buySet does, for every subset short of the whole set', () => {
    let cases = 0;
    for (const set of COSMETIC_SETS) for (const owned of subsets(set.items).filter(s => s.length < set.items.length)) {
      const p = { inventory: [...owned] } as unknown as Profile, st = { gold: 1_000_000 } as unknown as ProfileStats;
      buySet(p, st, set.id, SEASON_IDS);
      const q = quoteSet(set.id, owned, CATALOGUE_VERSION);
      expect(q, `${set.id} owning ${owned.join()}`).toEqual({ kind: 'ok', price: 1_000_000 - st.gold, missing: p.inventory.slice(owned.length), seasons: expect.any(Array) });
      cases++;
    }
    expect(cases).toBe(COSMETIC_SETS.reduce((n, s) => n + 2 ** s.items.length - 1, 0));
  });

  it('splits every set price over its missing parts: each part pays at least 1 gold, the parts sum to the set price', () => {
    for (const set of COSMETIC_SETS) for (const missing of subsets(set.items).filter(s => s.length > 0)) {
      const prices = missing.map(id => catalogueItem(id)!.price), q = quoteSet(set.id, set.items.filter(id => !missing.includes(id)), CATALOGUE_VERSION);
      if (q.kind !== 'ok') throw new Error(set.id);
      const shares = splitSetPrice(prices, q.price);
      expect(shares.length, `${set.id} missing ${missing.join()}`).toBe(missing.length);
      expect(shares.every(n => Number.isInteger(n) && n >= 1), `${set.id} missing ${missing.join()}`).toBe(true);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(q.price);
    }
  });

  it('names one set per part, so a booked part names its set', () => {
    const parts = COSMETIC_SETS.flatMap(s => s.items);
    expect(new Set(parts).size).toBe(parts.length);
    for (const set of COSMETIC_SETS) for (const id of set.items) expect(setOfItem(id)).toBe(set.id);
    expect(setOfItem('cap:rot')).toBe('lifeguard');   // a set names one colour (#1686): the other caps belong to no set
    expect(setOfItem('cap')).toBeNull();
    expect(setOfItem('cap:gelb')).toBeNull();
  });
});
