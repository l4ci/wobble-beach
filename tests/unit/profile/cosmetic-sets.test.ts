import { describe, expect, it } from 'vitest';
import { ITEMS, cosmeticById, itemById } from '../../../src/data/items';
import { SEASON_IDS, activeSeasons } from '../../../src/data/seasons';
import { COSMETIC_SETS, cosmeticSetById, completeSets } from '../../../src/data/cosmetic-sets';
import { setOffer, setPrice, setSeason, setSections } from '../../../src/profile/cosmetic-sets';
import { buy, buySet, buyStatus, setBuyStatus } from '../../../src/profile/shop';
import { thresholdFor } from '../../../src/profile/level';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/config/types';

const winter = activeSeasons(2026, 12, 1), july = activeSeasons(2026, 7, 1);
const santa = cosmeticSetById('santa')!, elf = cosmeticSetById('elf')!;
const price = (id: string) => itemById(id)!.price;
const profile = (inventory: string[] = ['bumps']): Profile => ({ id: 'p', name: 'Ada', color: 'Blau', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory });
const stats = (gold: number) => ({ ...newProfileStats(), xp: thresholdFor(30), gold });

it('setPrice: the missing parts minus 20 %, floored on the sum, not per part', () => {
  expect(setPrice([150, 121, 202])).toBe(378);   // 473 × 0.8 = 378.4; per part it would be 120 + 96 + 161 = 377
  expect(setPrice([])).toBe(0);
});

describe('setOffer', () => {
  it.each([
    ['chef', 'apron', 190, 152, 38, 130, 104],
    ['tourist', 'stripedswimsuit', 260, 208, 52, 200, 160],
    ['surfer', 'boardshorts', 210, 168, 42, 150, 120],
    ['champion', 'volleyballjersey', 230, 184, 46, 170, 136],
  ] as const)('reprices the %s set and its saving after its body moves to Pebble (#2316)', (id, body, fullPrice, price, saving, ownedFull, ownedPrice) => {
    const set = cosmeticSetById(id)!;
    const offer = setOffer([], set);
    expect(offer).toMatchObject({ fullPrice, price });
    expect(offer.fullPrice - offer.price).toBe(saving);
    const ownedBody = setOffer([body], set);
    expect(ownedBody).toMatchObject({ fullPrice: ownedFull, price: ownedPrice, owned: [body] });
  });


  it('lists owned and missing parts; an owned part lowers the price', () => {
    const full = setOffer(['bumps'], santa, winter);
    expect(full).toMatchObject({ owned: [], missing: ['santahat', 'santabeard', 'santaoutfit'], offered: true, complete: false });
    expect(full.fullPrice).toBe(price('santahat') + price('santabeard') + price('santaoutfit'));
    expect(full.price).toBe(Math.floor(full.fullPrice * 0.8));
    const part = setOffer(['bumps', 'santabeard'], santa, winter);
    expect(part).toMatchObject({ owned: ['santabeard'], missing: ['santahat', 'santaoutfit'] });
    expect(part.fullPrice).toBe(price('santahat') + price('santaoutfit'));
    expect(part.price).toBe(Math.floor(part.fullPrice * 0.8));
    expect(part.price).toBeLessThan(full.price);
  });

  it('a complete set costs nothing and counts as complete', () => {
    const offer = setOffer(['santahat', 'santabeard', 'santaoutfit'], santa, winter);
    expect(offer).toMatchObject({ missing: [], fullPrice: 0, price: 0, complete: true, offered: true });
  });

  it('is offered only while every part is on sale: Santa and Elf only in winter', () => {
    for (const month of [12, 1, 2, 3, 7, 11]) {
      const seasons = activeSeasons(2026, month, 1), on = [12, 1, 2].includes(month);
      expect(setOffer([], santa, seasons).offered, `santa, month ${month}`).toBe(on);
      expect(setOffer([], elf, seasons).offered, `elf, month ${month}`).toBe(on);
    }
    expect(setOffer(['santahat', 'santabeard', 'santaoutfit'], santa, july).offered).toBe(false);
  });

  it('a level reward in a set is never offered', () => {
    const reward = ITEMS.find(i => i.level !== undefined)!, paid = ITEMS.find(i => i.level === undefined && i.price > 0 && !i.season)!;
    expect(setOffer([], { id: 't', category: 'style', items: [paid.id] }).offered).toBe(true);
    expect(setOffer([], { id: 't', category: 'style', items: [reward.id, paid.id] }).offered).toBe(false);
  });
});

describe('setBuyStatus and buySet', () => {
  it('buys every missing part for the set price, once', () => {
    const p = profile(['bumps', 'santabeard']), st = stats(1000), offer = setOffer(p.inventory, santa, winter);
    expect(setBuyStatus(p, st, santa, winter)).toEqual({ kind: 'buyable' });
    buySet(p, st, 'santa', winter);
    expect(st.gold).toBe(1000 - offer.price);
    expect(p.inventory).toEqual(['bumps', 'santabeard', 'santahat', 'santaoutfit']);
    expect(completeSets(p.inventory)).toBe(1);
    expect(setBuyStatus(p, st, santa, winter)).toEqual({ kind: 'owned' });
  });

  it('one gold short: throws and changes neither gold nor inventory', () => {
    const p = profile(), gold = setOffer(p.inventory, elf, winter).price - 1, st = stats(gold);
    expect(setBuyStatus(p, st, elf, winter)).toEqual({ kind: 'short', missing: 1 });
    expect(() => buySet(p, st, 'elf', winter)).toThrow();
    expect(st.gold).toBe(gold);
    expect(p.inventory).toEqual(['bumps']);
  });

  it('out of season or complete: throws without change', () => {
    const p = profile(), st = stats(5000);
    expect(setBuyStatus(p, st, santa, july)).toEqual({ kind: 'season', season: 'winter' });
    expect(() => buySet(p, st, 'santa', july)).toThrow();
    const done = profile(['elfhat', 'elfoutfit']);
    expect(() => buySet(done, st, 'elf', winter)).toThrow();
    expect(() => buySet(p, st, 'nope', winter)).toThrow();
    expect(st.gold).toBe(5000);
    expect(p.inventory).toEqual(['bumps']);
    expect(done.inventory).toEqual(['elfhat', 'elfoutfit']);
  });

  it('single parts of a set stay buyable at their normal price', () => {
    const p = profile(), st = stats(1000);
    for (const id of COSMETIC_SETS.flatMap(s => s.items)) expect(buyStatus(p, st, id, SEASON_IDS), id).toEqual({ kind: 'buyable' });
    buy(p, st, 'elfhat', winter);
    expect(st.gold).toBe(1000 - price('elfhat'));
    expect(setOffer(p.inventory, elf, winter).price).toBe(Math.floor(price('elfoutfit') * 0.8));
  });
});

// #1686 ruling 6: only the colour the set names counts. The Lifeguard names the red cap (`cap:rot`).
describe('a set names one colour', () => {
  const lifeguard = cosmeticSetById('lifeguard')!;

  it('another colour of the item is no owned part: it does not lower the price, mark the part or complete the set', () => {
    const o = setOffer(['bumps', 'cap', 'cap:gelb', 'lifeguardswimsuit', 'whistle'], lifeguard, july);
    expect(o).toMatchObject({ owned: ['lifeguardswimsuit', 'whistle'], missing: ['cap:rot'], offered: true, complete: false });
    expect(o.price).toBe(Math.floor(price('cap:rot') * 0.8));
    expect(completeSets(['cap:gelb', 'lifeguardswimsuit', 'whistle'])).toBe(0);
    expect(completeSets(['cap:rot', 'lifeguardswimsuit', 'whistle'])).toBe(1);
  });

  it('buying the set adds the named colour next to the other colour already owned', () => {
    const p = profile(['bumps', 'cap:gelb']), st = stats(5000);
    buySet(p, st, 'lifeguard', july);
    expect(p.inventory).toEqual(['bumps', 'cap:gelb', 'cap:rot', 'lifeguardswimsuit', 'whistle']);
  });

  it('a permanent set sells all year; a seasonal set only in its season (AC-3, AC-4)', () => {
    expect(setOffer([], cosmeticSetById('knight')!, july).offered).toBe(true);
    expect(setOffer([], cosmeticSetById('snowman')!, july).offered).toBe(false);
    expect(setOffer([], cosmeticSetById('snowman')!, winter).offered).toBe(true);   // a permanent part does not make it permanent
    expect(setOffer([], cosmeticSetById('halloweenghost')!, winter).offered).toBe(false);
  });

  it('Mummy and Vampire are Halloween sets (#1735): on sale only in the Halloween window, single parts too', () => {
    const halloween = activeSeasons(2026, 10, 18), november = activeSeasons(2026, 11, 1);
    for (const id of ['mummy', 'vampire']) {
      const set = cosmeticSetById(id)!;
      for (const part of set.items) expect(itemById(part), part).toMatchObject({ season: 'halloween' });
      expect(setOffer([], set, halloween).offered, id).toBe(true);
      expect(setOffer([], set, november).offered, id).toBe(false);
      expect(setOffer([], set, july).offered, id).toBe(false);
    }
  });
});

// #1734: the Sets view by category.
describe('setSections', () => {
  const sets = ['knight', 'santa', 'chef', 'ski', 'elf'].map(id => cosmeticSetById(id)!);
  const ids = (sections: ReturnType<typeof setSections<typeof sets[number]>>) => sections.map(s => [s.category, s.entries.map(e => e.id)]);

  it('groups in the fixed category order, keeps list order inside a category and drops empty categories', () => {
    expect(ids(setSections(sets, s => s, july))).toEqual([['jobs', ['chef']], ['heroes', ['knight']], ['sport', ['ski']], ['holidays', ['santa', 'elf']]]);
  });
  it('puts Holidays first while one of its sets is in season', () => {
    expect(ids(setSections(sets, s => s, winter))[0]).toEqual(['holidays', ['santa', 'elf']]);
  });
  it('names the season of a seasonal set, none for a permanent one', () => {
    expect([setSeason(santa), setSeason(cosmeticSetById('ski')!), setSeason(cosmeticSetById('knight')!)]).toEqual(['winter', 'winter', undefined]);
  });
});

it('Snowman prices and buys the missing colour and ball for an owner of its old three parts', () => {
  const old = ['carrotnose', 'charcoaleyes', 'bobblebeanie'];
  const snowman = cosmeticSetById('snowman')!;
  const missing = ['color:Schneemann', 'ball:snowball'];
  const fullPrice = missing.reduce((sum, id) => sum + cosmeticById(id)!.price, 0);
  expect(setOffer(old, snowman, winter)).toMatchObject({ owned: old, missing, complete: false, offered: true, fullPrice, price: setPrice(missing.map(id => cosmeticById(id)!.price)) });
  expect(completeSets(old)).toBe(0);
  expect(completeSets([...old, ...missing])).toBe(1);
  expect(setOffer(old, snowman, july).offered).toBe(false);
  const p = profile([...old]), st = stats(5000);
  buySet(p, st, 'snowman', winter);
  expect(p.inventory).toEqual([...old, ...missing]);
  expect(st.gold).toBe(5000 - setPrice(missing.map(id => cosmeticById(id)!.price)));
});


describe('set rarity gates', () => {
  it('requires its rarest permanent part even if that part is owned', () => {
    const knight = cosmeticSetById('knight')!, p = profile(['knightarmor']);
    expect(setBuyStatus(p, { ...stats(5000), xp: thresholdFor(30) - 1 }, knight)).toEqual({ kind: 'level', level: 30 });
    expect(setBuyStatus(p, { ...stats(5000), xp: thresholdFor(30) }, knight)).toEqual({ kind: 'buyable' });
    expect(setBuyStatus(profile([...knight.items]), stats(0), knight)).toEqual({ kind: 'owned' });
  });
  it('exempts seasonal Pearl parts while keeping permanent Shell gates and season checks', () => {
    const mixed = { id: 'mixed', category: 'style' as const, items: ['vampirecape', 'cap:lila'] };
    const halloween = ['halloween'] as const;
    expect(setBuyStatus(profile(), { ...stats(5000), xp: thresholdFor(10) - 1 }, mixed, halloween)).toEqual({ kind: 'level', level: 10 });
    expect(setBuyStatus(profile(), { ...stats(5000), xp: thresholdFor(10) }, mixed, halloween)).toEqual({ kind: 'buyable' });
    expect(setBuyStatus(profile(), stats(0), mixed)).toEqual({ kind: 'season', season: 'halloween' });
    expect(setBuyStatus(profile(), stats(5000), cosmeticSetById('vampire')!, halloween)).toEqual({ kind: 'buyable' });
  });
  it('refuses a set before gold and buys its missing parts for the same price at the gate', () => {
    const knight = cosmeticSetById('knight')!, p = profile(['knightarmor']), st = { ...stats(0), xp: thresholdFor(30) - 1 };
    expect(setBuyStatus(p, st, knight)).toEqual({ kind: 'level', level: 30 });
    expect(() => buySet(p, st, 'knight')).toThrow();
    expect(p.inventory).toEqual(['knightarmor']);
    expect(st.gold).toBe(0);
    st.xp = thresholdFor(30); st.gold = 5000;
    const offer = setOffer(p.inventory, knight);
    buySet(p, st, 'knight');
    expect(st.gold).toBe(5000 - offer.price);
    expect(p.inventory).toEqual(['knightarmor', 'knighthelmet']);
  });
});
