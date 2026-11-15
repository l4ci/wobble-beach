import { describe, expect, it } from 'vitest';
import type { Profile } from '../../../src/config/types';
import { ballById, equippedBall } from '../../../src/data/balls';
import { activeSeasons } from '../../../src/data/seasons';
import { MILESTONE_ITEMS } from '../../../src/data/level-rewards';
import { levelRewards, milestoneItemsUpTo } from '../../../src/profile/economy';
import { equipBall, rerollPick } from '../../../src/profile/inventory';
import { newProfileStats } from '../../../src/profile/model';
import { buy, buyStatus, shopItems } from '../../../src/profile/shop';
import { decodeProfiles, encodeProfiles } from '../../../src/storage/profile-codec';
import { inventoryView } from '../../../src/ui/screens/inventory-model';

const profile = (): Profile => ({ id: 'p', name: 'Ada', color: 'Blau', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2,
  country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'] });
const labels = { random: 'Random', item: (id: string) => id, part: (id: string) => id, color: (id: string) => id,
  gold: (n: number) => `${n} gold`, state: (state: string) => state };

describe('winter present ball', () => {
  it('uses the normal paid-ball price and winter metadata', () => {
    expect(ballById('ball:present')).toMatchObject({ kind: 'ball', price: 125, season: 'winter' });
  });

  it.each(Array.from({ length: 12 }, (_, i) => i + 1))('lists and sells it only in winter (month %i)', month => {
    const seasons = activeSeasons(2026, month, 1), winter = [12, 1, 2].includes(month);
    const p = profile(), stats = { ...newProfileStats(), gold: 125 };
    expect(shopItems(seasons).some(item => item.id === 'ball:present')).toBe(winter);
    expect(buyStatus(p, stats, 'ball:present', seasons)).toEqual(winter ? { kind: 'buyable' } : { kind: 'season', season: 'winter' });
    if (winter) {
      buy(p, stats, 'ball:present', seasons);
      expect(stats.gold).toBe(0);
      expect(p.inventory).toContain('ball:present');
    } else {
      expect(() => buy(p, stats, 'ball:present', seasons)).toThrow('außerhalb der Saison');
      expect(stats.gold).toBe(125);
      expect(p.inventory).not.toContain('ball:present');
    }
  });

  it('labels the wardrobe preview in winter and disables its purchase in summer', () => {
    for (const seasons of [['winter'] as const, []]) {
      const view = inventoryView({ profile: profile(), stats: { ...newProfileStats(), gold: 500 }, category: 'ball',
        picked: 'ball:present', preview: 'ball:present', seasons }, labels);
      expect(view.buyBar).toMatchObject({ hidden: false, bare: false, season: 'winter', price: 125,
        disabled: seasons.length === 0, status: seasons.length ? { kind: 'buyable' } : { kind: 'season', season: 'winter' } });
    }
  });

  it('preserves ownership across reload and allows equipping and Random all year', () => {
    const p = profile();
    buy(p, { ...newProfileStats(), gold: 125 }, 'ball:present', ['winter']);
    p.ball = equipBall(p, 'ball:present');
    const restored = decodeProfiles(encodeProfiles([p]), p.id, () => 'unused').profiles[0]!;
    expect(equippedBall(restored)).toBe('ball:present');
    expect(buyStatus(restored, newProfileStats(), 'ball:present', [])).toEqual({ kind: 'owned' });
    expect(equipBall(restored, 'ball:present')).toBe('ball:present');
    expect(rerollPick({ ...restored, ball: 'ball:logo' }, 'ball', () => 0)).toBe('ball:present');
    expect(rerollPick(profile(), 'ball', () => 0.99)).toBe('ball:logo');
  });

  it('applies the existing season helper to ball milestone rewards too', () => {
    // Inject after the catalog has loaded: the paid present itself is not a level item.
    const milestones = MILESTONE_ITEMS as Record<number, string>;
    milestones[30] = 'ball:present';
    try {
      expect(levelRewards(29, 30, []).items).not.toContain('ball:present');
      expect(milestoneItemsUpTo(30, [])).not.toContain('ball:present');
      expect(levelRewards(29, 30, ['winter']).items).toContain('ball:present');
      expect(milestoneItemsUpTo(30, ['winter'])).toContain('ball:present');
    } finally { delete milestones[30]; }
  });
});
