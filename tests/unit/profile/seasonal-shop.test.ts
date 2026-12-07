import { afterEach, expect, it } from 'vitest';
import { itemById, type Item } from '../../../src/data/items';
import { priceOf } from '../../../src/data/rarity';
import { activeSeasons, type SeasonId } from '../../../src/data/seasons';
import { buy, buyStatus, shopItems } from '../../../src/profile/shop';
import { newProfileStats } from '../../../src/profile/model';
import { decodeProfiles, encodeProfiles } from '../../../src/storage/profile-codec';
import { equip } from '../../../src/profile/inventory';
import type { Profile } from '../../../src/config/types';

const cap = itemById('cap')! as Item & { season?: SeasonId };
afterEach(() => { delete cap.season; });
const profile = (): Profile => ({ id: 'p', name: 'Ada', color: 'Blau', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps'] });

it('offers and sells a winter item only during the existing winter window', () => {
  cap.season = 'winter';
  for (const month of [12, 1, 2, 3, 7, 11]) {
    const seasons = activeSeasons(2026, month, 1), winter = [12, 1, 2].includes(month);
    expect(shopItems(seasons).some(i => i.id === 'cap'), `month ${month}`).toBe(winter);
    const p = profile(), st = { ...newProfileStats(), gold: 500 };
    if (winter) {
      buy(p, st, 'cap', seasons);
      expect(st.gold).toBe(500 - priceOf('cap'));
      expect(p.inventory).toContain('cap');
    } else {
      expect(buyStatus(p, st, 'cap', seasons)).toEqual({ kind: 'season', season: 'winter' });
      expect(() => buy(p, st, 'cap', seasons)).toThrow();
      expect(st.gold).toBe(500);
      expect(p.inventory).toEqual(['bumps']);
    }
  }
});

it('keeps an owned seasonal item usable outside its season', () => {
  cap.season = 'winter';
  const p = profile(); p.inventory.push('cap');
  const summer = activeSeasons(2026, 7, 1);
  expect(shopItems(summer).some(i => i.id === 'cap')).toBe(false);
  expect(buyStatus(p, newProfileStats(), 'cap', summer)).toEqual({ kind: 'owned' });
  p.skin = equip(p, 'cap');
  expect(p.skin.parts).toEqual(['cap']);
  expect(p.inventory).toEqual(['bumps', 'cap']);
  const restored = decodeProfiles(encodeProfiles([p]), p.id, () => 'unused').profiles[0];
  expect(restored.inventory).toContain('cap');
  expect(restored.skin.parts).toEqual(['cap']);
});
