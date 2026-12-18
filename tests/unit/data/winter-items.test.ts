import { buy, buyStatus, shopItems } from '../../../src/profile/shop';
import { ownedColors } from '../../../src/profile/colors';
import { equip } from '../../../src/profile/inventory';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/config/types';
import { describe, expect, it } from 'vitest';
import { cosmeticById, itemById, itemInSeason, normInventory, normSkinRef } from '../../../src/data/items';
import { resolveSkin } from '../../../src/render/skins/registry';
import { activeSeasons } from '../../../src/data/seasons';
import { priceOf } from '../../../src/data/rarity';

const wardrobe = ['antlers', 'icingoutfit', 'icingsmile', 'icingswirl'];
const christmasWardrobe = ['santahat', 'santabeard', 'santaoutfit', 'elfhat', 'elfoutfit', 'ball:present'];
describe('winter wardrobe', () => {
  it('adds four correctly slotted, drawable winter parts at their rarity prices', () => {
    expect(wardrobe.map(id => itemById(id)?.slot)).toEqual(['head-top', 'body', 'mouth', 'head-top']);
    for (const id of wardrobe) {
      expect(itemById(id)).toMatchObject({ price: priceOf(id), season: 'winter' });
      expect(priceOf(id), id).toBeGreaterThan(0);
      expect(resolveSkin({ id: 'bumps', parts: [id] }).parts[0]?.id).toBe(id);
    }
  });
  it('limits acquisition to Dec–Feb and retains owned equipment in July', () => {
    for (const id of wardrobe) {
      const item = cosmeticById(id);
      expect(item).toBeDefined();
      for (const month of [12, 1, 2]) expect(itemInSeason(item, activeSeasons(2026, month, 14))).toBe(true);
      expect(itemInSeason(item, activeSeasons(2026, 7, 14))).toBe(false);
      expect(normInventory([id])).toContain(id);
      expect(normSkinRef({ id: 'plain', parts: [id] }).parts).toContain(id);
    }
  });
});
describe('christmas wardrobe (#2611)', () => {
  it('sells Santa, Elf and the present ball only in the Christmas window and keeps them owned after it', () => {
    for (const id of christmasWardrobe) {
      const item = cosmeticById(id);
      expect(item?.season, id).toBe('christmas');
      expect(itemInSeason(item, activeSeasons(2026, 12, 14)), id).toBe(true);
      expect(itemInSeason(item, activeSeasons(2026, 12, 27)), id).toBe(false);
      expect(itemInSeason(item, activeSeasons(2026, 1, 14)), id).toBe(false);
      expect(normInventory([id])).toContain(id);
    }
  });
});
describe('snowman face products', () => {
  it('uses independent eyes and glasses slots at the winter base price', () => {
    expect(itemById('charcoaleyes')).toMatchObject({ slot: 'eyes', price: priceOf('charcoaleyes'), season: 'winter' });
    expect(itemById('carrotnose')).toMatchObject({ slot: 'eye-line', price: priceOf('carrotnose'), season: 'winter' });
    const skin = resolveSkin({ id: 'spiky', parts: ['charcoaleyes', 'carrotnose'] });
    expect(skin.eyes?.id).toBe('charcoaleyes');
    expect(skin.parts.map(p => p.id)).toEqual(['carrotnose']);
  });
});

it('buys the winter collection in January and keeps it wearable after the season', () => {
  const ids = [...wardrobe, 'charcoaleyes', 'carrotnose', 'color:Schneemann'];
  const profile: Profile = { id: 'winter', name: 'Winter', color: 'Orange', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2,
    country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps'] };
  const stats = { ...newProfileStats(), gold: 5000 };
  const january = activeSeasons(2026, 1, 14), july = activeSeasons(2026, 7, 14);
  const sold = (seasons: readonly ('winter')[]) => new Set(shopItems(seasons).map(item => item.id));
  for (const id of ids) {
    if (!id.startsWith('color:')) {
      expect(sold(['winter']).has(id)).toBe(true);
      expect(sold([]).has(id)).toBe(false);
    }
    expect(buyStatus(profile, stats, id, july)).toMatchObject({ kind: 'season' });
    expect(() => buy(profile, stats, id, july)).toThrow('season');
    buy(profile, stats, id, january);
    expect(buyStatus(profile, stats, id, july)).toEqual({ kind: 'owned' });
    if (id.startsWith('color:')) expect(ownedColors(profile)).toContain('Schneemann');
    else { profile.skin = equip(profile, id); expect(profile.skin.parts).toContain(id); }
  }
});
