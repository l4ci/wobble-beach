import { describe, expect, it } from 'vitest';
import { BALL_ITEMS } from '../../../src/data/balls';
import { COLOR_ITEMS, FREE_ITEMS, ITEMS } from '../../../src/data/items';
import { buy, buyStatus } from '../../../src/profile/shop';
import { newProfileStats } from '../../../src/profile/model';
import { decodeProfiles, encodeProfiles } from '../../../src/storage/profile-codec';
import type { Profile } from '../../../src/config/types';

const catalog = [...ITEMS, ...BALL_ITEMS, ...COLOR_ITEMS];
const tier = (id: string): unknown => Reflect.get(catalog.find(i => i.id === id)!, 'rarity');

describe('rarity economy', () => {
  it('prices the four rarity tiers consistently, including variants in different tiers', () => {
    const representatives = ['cap', 'cap:lila', 'pirate', 'spacesuit'];
    expect(representatives.map(tier)).toEqual(['pebble', 'shell', 'starfish', 'pearl']);
    expect(representatives.map(id => catalog.find(i => i.id === id)!.price)).toEqual([60, 110, 200, 400]);
    const prices = new Map<unknown, number>();
    for (const item of catalog) {
      const rarity = Reflect.get(item, 'rarity');
      if (FREE_ITEMS.includes(item.id) || ('level' in item && item.level !== undefined) || item.id === 'color:Gold') {
        expect(rarity, item.id).toBeUndefined();
      } else {
        expect(['pebble', 'shell', 'starfish', 'pearl'], item.id).toContain(rarity);
        if (prices.has(rarity)) expect(item.price, item.id).toBe(prices.get(rarity));
        prices.set(rarity, item.price);
      }
    }
    expect(catalog.find(i => i.id === 'color:Gold')!.price).toBe(1000);
  });

  it('preserves a save owning repriced items without charging or refunding gold on load or rejected repeat purchases', () => {
    const owned = ['cap', 'cap:lila', 'spacesuit', 'ball:white', 'color:Pink'];
    const p: Profile = { id: 'p1', name: 'Saved', color: 'Pink', device: 'auto', country: 'DE',
      skin: { id: 'bumps', parts: ['cap:lila', 'spacesuit'] }, ball: 'ball:white', ballEquipmentVersion: 2,
      inventory: [...FREE_ITEMS, ...owned] };
    const stats = { ...newProfileStats(), gold: 347, goldEarned: 900 };
    const saved = { profiles: encodeProfiles([p]), stats: JSON.stringify(stats) };
    const restored = decodeProfiles(saved.profiles, p.id, () => 'unused').profiles[0]!;
    const restoredStats = JSON.parse(saved.stats) as typeof stats;
    expect(restored).toEqual(p);
    for (const id of owned) {
      expect(buyStatus(restored, restoredStats, id)).toEqual({ kind: 'owned' });
      expect(() => buy(restored, restoredStats, id)).toThrow(/besessen/);
    }
    expect(restored).toEqual(p);
    expect(restoredStats).toEqual(stats);
    expect(JSON.parse(encodeProfiles([restored]))).toEqual(JSON.parse(saved.profiles));
  });
});
