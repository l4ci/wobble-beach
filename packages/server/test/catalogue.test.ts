import { describe, expect, it } from 'vitest';
import { SEASON_IDS } from '../../../src/data/seasons';
import { COSMETIC_SETS, SET_DISCOUNT_PERCENT, type CosmeticSet } from '../../../src/data/cosmetic-sets';
import { setOffer } from '../../../src/profile/cosmetic-sets';
import { ITEMS, FREE_ITEMS, COLOR_ITEMS, cosmeticById, type CosmeticItem } from '../../../src/data/items';
import { BALL_ITEMS } from '../../../src/data/balls';
import { CATALOGUE_VERSION, buySet, catalogueVersionOf, saleCatalogue } from '../../../src/profile/shop';
import type { Profile, ProfileStats } from '../../../src/config/types';
import { decideSet, setPurchaseEntries, setPurchaseOf } from '../src/shop';
import { catalogueItem, quote, quoteSet, seasonsAt, setOfItem, splitSetPrice } from '../src/catalogue';

// AC-4 (#1344): the server's catalogue is the client's, item for item and price for price, at the current version.
const sold = new Set(saleCatalogue().map(i => i.id));
/** The version of an older catalogue (#1949): today's sale table with `items` and `sets` rewritten. */
const versionOf = (items: (sale: CosmeticItem[]) => CosmeticItem[], sets: (all: readonly CosmeticSet[]) => readonly CosmeticSet[] = all => all) =>
  catalogueVersionOf({ items: items(saleCatalogue()), sets: sets(COSMETIC_SETS), setDiscountPercent: SET_DISCOUNT_PERCENT });

describe('server sale catalogue', () => {
  it('quotes the four Gingerbread items and their set with the client Winter rule (#1856, #2611)', () => {
    const ids = ['icingoutfit', 'icingsmile', 'candyeyes', 'icingswirl'];
    // A client from before Gingerbread sells none of its items and has no Gingerbread set.
    const before = versionOf(sale => sale.filter(i => !ids.includes(i.id) && i.id !== 'color:Lebkuchen'), all => all.filter(s => s.id !== 'gingerbread'));
    expect(before).not.toBe(CATALOGUE_VERSION);
    for (const id of ids) {
      expect(quote(id, CATALOGUE_VERSION), id).toMatchObject({ kind: 'ok', season: 'winter' });
      expect(catalogueItem(id)?.price).toBe(cosmeticById(id)?.price);
      expect(quote(id, before)).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
    }
    expect(quoteSet('gingerbread', [], CATALOGUE_VERSION)).toMatchObject({ kind: 'ok', missing: [...ids, 'color:Lebkuchen'], seasons: ['winter'] });
    for (const [at, onSale] of [[Date.UTC(2026, 10, 28, 12), false], [Date.UTC(2026, 11, 1, 12), true],
      [Date.UTC(2026, 11, 28, 12), true], [Date.UTC(2027, 1, 15, 12), true], [Date.UTC(2027, 2, 3, 12), false]] as const) {
      expect(seasonsAt(at).includes('winter')).toBe(onSale);
    }
  });

  it('prices every item the client shop sells in any season at its src/data price, for the current version', () => {
    expect(sold.size).toBeGreaterThan(500);
    for (const id of sold) {
      expect(catalogueItem(id)?.price, id).toBe(cosmeticById(id)!.price);
      expect(quote(id, CATALOGUE_VERSION)).toEqual({ kind: 'ok', price: cosmeticById(id)!.price, season: catalogueItem(id)!.season });
    }
  });

  it('quotes the Mummy and Vampire parts as Halloween at the current version (#1735) and refuses an all-year quote', () => {
    const halloween = ['mummywrap', 'mummybody', 'vampirecape', 'vampirecape:rot', 'fangs', 'fangs:grau'];
    // A client from before #1735 sells Mummy and Vampire all year; its quote is refused, not booked out of season.
    const allYear = versionOf(sale => sale.map(i => halloween.includes(i.id) ? { ...i, season: undefined } : i));
    expect(allYear).not.toBe(CATALOGUE_VERSION);
    expect(quote('fangs', allYear)).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
    expect(quoteSet('vampire', [], allYear)).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
    for (const id of halloween) expect(quote(id, CATALOGUE_VERSION), id).toMatchObject({ kind: 'ok', season: 'halloween' });
    expect(quoteSet('mummy', [], CATALOGUE_VERSION)).toMatchObject({ kind: 'ok', missing: ['mummywrap', 'mummybody'], seasons: ['halloween'] });
    expect(quoteSet('vampire', [], CATALOGUE_VERSION)).toMatchObject({ kind: 'ok', missing: ['vampirecape', 'fangs'], seasons: ['halloween'] });
    // The Ice Cream and Surfer sets stay permanent.
    expect(quote('roundeyes:blau', CATALOGUE_VERSION)).toEqual({ kind: 'ok', price: 20, season: undefined });
    expect(quoteSet('icecream', [], CATALOGUE_VERSION)).toMatchObject({ kind: 'ok', missing: ['sellerhat', 'stripedapron', 'icecreamcone'], seasons: [] });
    expect(quote('frogbody', CATALOGUE_VERSION)).toEqual({ kind: 'ok', price: 240, season: undefined });
    expect(quoteSet('surfer', [], CATALOGUE_VERSION)).toMatchObject({ kind: 'ok', missing: ['surferhair', 'boardshorts', 'shellnecklace'], seasons: [] });
  });

  it.each([
    ['weekSpace', [5, 17], ['ball:comet', 'ball:icecomet'], ['astronaut', 'robot', 'alien']],
    ['weekOcean', [7, 19], ['ball:porthole', 'ball:pearl'], ['olddiver', 'merfolk', 'octopus']],
    ['weekChampions', [8, 16], ['ball:rosette'], ['champion', 'boxer', 'racingdriver']],
    ['weekHeroes', [9, 13], ['ball:maskedball'], ['classichero', 'moonowl', 'beetlehero', 'badgerhero', 'coloursquad']],
    ['weekTime', [11, 8], ['ball:pocketwatch'], ['caveman', 'pharaoh', 'knight']],
  ] as const)('sells the balls of %s in their week only, with the time-zone span at the edges, and its sets all year (#2950)', (week, [m, monday], balls, sets) => {
    const on = (day: number, h = 12) => seasonsAt(Date.UTC(2027, m - 1, monday + day, h)).includes(week);
    for (const id of balls) expect(quote(id, CATALOGUE_VERSION), id).toEqual({ kind: 'ok', price: 110, season: week });
    expect([on(-1, 9), on(-1, 10), on(0), on(6), on(7, 11), on(7, 12)]).toEqual([false, true, true, true, true, false]);
    for (const set of sets) expect(quoteSet(set, [], CATALOGUE_VERSION), set).toMatchObject({ kind: 'ok', seasons: [] });
  });
  it('sells the balls of spring, summer and autumn in their months only, with the time-zone span at the edges (#3143)', () => {
    const on = (id: 'spring' | 'summer' | 'autumn', m: number, d: number, h = 12) => seasonsAt(Date.UTC(2027, m - 1, d, h)).includes(id);
    for (const [ball, season] of [['ball:blossom', 'spring'], ['ball:palm', 'summer'], ['ball:leaf', 'autumn']]) expect(quote(ball!, CATALOGUE_VERSION), ball).toEqual({ kind: 'ok', price: 110, season });
    expect([on('spring', 2, 28, 9), on('spring', 2, 28, 10), on('spring', 6, 1, 11), on('spring', 6, 1, 12)]).toEqual([false, true, true, false]);
    expect([on('summer', 5, 31, 9), on('summer', 5, 31, 10), on('summer', 9, 1, 11), on('summer', 9, 1, 12)]).toEqual([false, true, true, false]);
    expect([on('autumn', 8, 31, 9), on('autumn', 8, 31, 10), on('autumn', 12, 1, 11), on('autumn', 12, 1, 12)]).toEqual([false, true, true, false]);
  });
  it('sells the ball of a theme week in its week only, with the time-zone span at the edges (#2950)', () => {
    const on = (m: number, d: number, h = 12) => seasonsAt(Date.UTC(2027, m - 1, d, h)).includes('weekFairy');
    expect(quote('ball:frogking', CATALOGUE_VERSION)).toEqual({ kind: 'ok', price: 110, season: 'weekFairy' });
    expect([on(4, 18, 9), on(4, 18, 10), on(4, 19), on(4, 25), on(4, 26, 11), on(4, 26, 12)]).toEqual([false, true, true, true, true, false]);
    for (const set of ['unicorn', 'wizard', 'dragon']) expect(quoteSet(set, [], CATALOGUE_VERSION), set).toMatchObject({ kind: 'ok', seasons: [] });
  });

  it('puts Halloween on sale from October 18 to 31 in server time, with the time-zone span at the edges (#1735)', () => {
    const noonUtc = (m: number, d: number) => Date.UTC(2026, m - 1, d, 12);
    expect(seasonsAt(noonUtc(10, 16))).not.toContain('halloween');
    expect(seasonsAt(noonUtc(10, 18))).toContain('halloween');
    expect(seasonsAt(noonUtc(10, 31))).toContain('halloween');
    expect(seasonsAt(noonUtc(11, 2))).not.toContain('halloween');
    expect(seasonsAt(noonUtc(12, 13))).toEqual(expect.arrayContaining(['christmas', 'winter']));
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
      const p = { inventory: [...owned] } as unknown as Profile, st = { gold: 1_000_000, xp: 84100 } as unknown as ProfileStats;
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

it('quotes and books the Snowman colour and ball, and refuses the old catalogue and summer sale', () => {
  const owned = ['carrotnose', 'charcoaleyes', 'bobblebeanie'];
  const missing = ['color:Schneemann', 'ball:snowball'];
  const q = quoteSet('snowman', owned, CATALOGUE_VERSION);
  expect(q).toEqual({ kind: 'ok', price: 216, missing, seasons: ['winter'] });
  expect(quoteSet('snowman', owned, 12)).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
  missing.forEach(id => expect(setOfItem(id)).toBe('snowman'));
  const input = { profileId: 'p', setId: 'snowman', quoteVersion: CATALOGUE_VERSION, requestId: 'snow', at: Date.UTC(2026, 11, 10) };
  const state = { prior: null, holdsProfile: true, owned, balance: { gold: 1000, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 } };
  const result = decideSet(input, state);
  expect(result).toMatchObject({ kind: 'ok', purchase: { items: missing, price: 216 } });
  if (result.kind !== 'ok') throw new Error('expected purchase');
  const entries = setPurchaseEntries('account', result.purchase, 1);
  expect(entries.map(e => e.itemId)).toEqual(missing);
  expect(entries.reduce((sum, e) => sum - e.gold, 0)).toBe(216);
  expect(setPurchaseOf(entries)).toEqual(result.purchase);
  expect(decideSet({ ...input, at: Date.UTC(2026, 6, 10) }, state)).toEqual({ kind: 'out-of-season' });
});

// #1944: the approved sets with a matching colour or ball. The server quotes them with the same parts and price as the client
// set card (nothing owned), books each colour and ball to its set, and refuses a quote from catalogue 14, before the change.
it('quotes the sets with a matching colour or ball at the client price and refuses the catalogue before them', () => {
  const approved: Readonly<Record<string, { add: readonly string[]; price: number; seasons: readonly string[] }>> = {
    hawaii: { add: ['ball:coconut'], price: 416, seasons: [] },
    leprechaun: { add: ['color:Kleeblatt', 'ball:luckycoin'], price: 728, seasons: ['stPatrick'] },
    easterbunny: { add: ['color:Ostereier', 'ball:easteregg'], price: 744, seasons: ['easter'] },
    halloweenghost: { add: ['ball:pumpkin'], price: 384, seasons: ['halloween'] },
    gingerbread: { add: ['color:Lebkuchen'], price: 512, seasons: ['winter'] },
    sandcastle: { add: ['color:Sand', 'ball:beach'], price: 272, seasons: [] },
    frog: { add: ['color:Frosch'], price: 480, seasons: [] },
    giraffe: { add: ['color:Giraffe'], price: 424, seasons: [] },
    bee: { add: ['ball:honeycomb'], price: 328, seasons: [] },
    cat: { add: ['ball:yarn'], price: 328, seasons: [] },
    sunsetdj: { add: ['ball:vinyl'], price: 296, seasons: [] },
  };
  for (const [id, { add, price, seasons }] of Object.entries(approved)) {
    const set = COSMETIC_SETS.find(s => s.id === id)!;
    expect(set.items.slice(-add.length), id).toEqual(add);
    expect(quoteSet(id, [], CATALOGUE_VERSION), id).toEqual({ kind: 'ok', price, missing: [...set.items], seasons });
    expect(setOffer([], set, SEASON_IDS).price, id).toBe(price);
    expect(quoteSet(id, [], 14), id).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
    add.forEach(part => expect(setOfItem(part), part).toBe(id));
  }
});
