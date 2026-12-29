import { describe, expect, it } from 'vitest';
import type { PlaytestSetStore } from '../src/playtest-sets';
export const STANDARD = { v: 2, spikePower: 1.6, diveTicks: 20 }, OTHER = { v: 2, spikePower: 1.4, diveTicks: 20 }, THIRD = { v: 2, spikePower: 1.2, diveTicks: 30 };
const NOW = Date.UTC(2026, 11, 28);

/** What each store of the playtest numbers does (#3065); `make` gives an empty one, `admin` the id of an account that exists. */
export function playtestSetContract(name: string, make: () => Promise<PlaytestSetStore>, admin: () => Promise<string>) {
  describe(`3065 ${name} playtest sets`, () => {
    it('starts with the standard numbers as set 1 and an empty log', async () => {
      const store = await make();
      expect(await store.active()).toEqual({ no: 1, numbers: STANDARD });
      expect(await store.active()).toEqual({ no: 1, numbers: STANDARD });
      expect(await store.log()).toEqual([]);
    });
    it('makes new numbers a new set and names who changed them and when', async () => {
      const store = await make(), who = await admin();
      expect(await store.save(OTHER, 1, who, NOW)).toEqual({ no: 2, numbers: OTHER });
      expect(await store.active()).toEqual({ no: 2, numbers: OTHER });
      expect(await store.log()).toMatchObject([{ set: 2, numbers: OTHER, at: NOW, accountId: who }]);
    });
    it('uses the old number again when the same numbers come back, in any order of the fields', async () => {
      const store = await make(), who = await admin();
      await store.save(OTHER, 1, who, NOW);
      expect(await store.save({ diveTicks: 20, spikePower: 1.6, v: 2 }, 2, who, NOW + 1)).toMatchObject({ no: 1 });
      expect(await store.save(OTHER, 1, who, NOW + 2)).toMatchObject({ no: 2 });
      expect((await store.log()).map(l => [l.set, l.at])).toEqual([[2, NOW + 2], [1, NOW + 1], [2, NOW]]);
    });
    it('refuses a change that was made from numbers that are no longer active', async () => {
      const store = await make(), who = await admin();
      await store.save(OTHER, 1, who, NOW);
      expect(await store.save(THIRD, 1, who, NOW + 1)).toBeNull();
      expect(await store.active()).toEqual({ no: 2, numbers: OTHER });
      expect(await store.log()).toHaveLength(1);
    });
    it('writes no log line when nothing changes', async () => {
      const store = await make();
      expect(await store.save(STANDARD, 1, await admin(), NOW)).toEqual({ no: 1, numbers: STANDARD });
      expect(await store.log()).toEqual([]);
    });
    it('lets one of two changes at the same time win', async () => {
      const store = await make(), who = await admin(); await store.active();
      const saved = await Promise.all([store.save(OTHER, 1, who, NOW), store.save(THIRD, 1, who, NOW)]);
      expect(saved.filter(Boolean)).toHaveLength(1);
      expect(await store.log()).toHaveLength(1);
    });
    it('finds a set by its numbers, and knows no numbers that nobody saved', async () => {
      const store = await make(); await store.save(OTHER, 1, await admin(), NOW);
      expect(await store.find(STANDARD)).toBe(1); expect(await store.find(OTHER)).toBe(2);
      expect(await store.find(THIRD)).toBeNull(); expect(await store.find({ v: 2 })).toBeNull();
      expect([await store.has(2), await store.has(3)]).toEqual([true, false]);
    });
  });
}
