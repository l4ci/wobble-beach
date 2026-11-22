import { describe, expect, it } from 'vitest';
import { itemById, type Item } from '../../../src/data/items';
import { activeSeasons } from '../../../src/data/seasons';
import { COSMETIC_SETS, cosmeticSetById, completeSets } from '../../../src/data/cosmetic-sets';
import { setOffer } from '../../../src/profile/cosmetic-sets';
import { buy, buySet, buyStatus, setBuyStatus } from '../../../src/profile/shop';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/config/types';

const winter = activeSeasons(2026, 12, 1), july = activeSeasons(2026, 7, 1);
const santa = cosmeticSetById('santa')!, elf = cosmeticSetById('elf')!;
const price = (id: string) => itemById(id)!.price;
const profile = (inventory: string[] = ['bumps']): Profile => ({ id: 'p', name: 'Ada', color: 'Blau', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory });
const stats = (gold: number) => ({ ...newProfileStats(), gold });

describe('setOffer', () => {
  it('prices a set at the missing parts minus 20 %, floored on the sum, not per part', () => {
    const catalog: Item[] = [
      { id: 'a', slot: 'head-top', part: 'a', price: 150 }, { id: 'b', slot: 'mouth', part: 'b', price: 121 }, { id: 'c', slot: 'body', part: 'c', price: 202 },
    ];
    const offer = setOffer([], { id: 't', items: ['a', 'b', 'c'] }, [], catalog);
    expect(offer.fullPrice).toBe(473);
    expect(offer.price).toBe(378);   // 473 × 0.8 = 378.4; per part it would be 120 + 96 + 161 = 377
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
    const catalog: Item[] = [{ id: 'a', slot: 'head-top', part: 'a', price: 0, level: 5 }, { id: 'b', slot: 'body', part: 'b', price: 100 }];
    expect(setOffer([], { id: 't', items: ['a', 'b'] }, [], catalog).offered).toBe(false);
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
    for (const id of COSMETIC_SETS.flatMap(s => s.items)) expect(buyStatus(p, st, id, winter)).toEqual({ kind: 'buyable' });
    buy(p, st, 'elfhat', winter);
    expect(st.gold).toBe(1000 - price('elfhat'));
    expect(setOffer(p.inventory, elf, winter).price).toBe(Math.floor(price('elfoutfit') * 0.8));
  });
});
