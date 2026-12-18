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

const profile = (): Profile => ({ id: 'p', name: 'Ada', color: 'Blau', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2,
  country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'] });

describe('christmas present ball', () => {
  it('uses the Shell price and Christmas metadata', () => {
    expect(ballById('ball:present')).toMatchObject({ kind: 'ball', price: 110, season: 'christmas' });
  });

  it.each(Array.from({ length: 12 }, (_, i) => i + 1))('lists and sells it only at Christmas (month %i)', month => {
    const seasons = activeSeasons(2026, month, 14), winter = month === 12;
    const p = profile(), stats = { ...newProfileStats(), gold: 110 };
    expect(shopItems(seasons).some(item => item.id === 'ball:present')).toBe(winter);
    expect(buyStatus(p, stats, 'ball:present', seasons)).toEqual(winter ? { kind: 'buyable' } : { kind: 'season', season: 'christmas' });
    if (winter) {
      buy(p, stats, 'ball:present', seasons);
      expect(stats.gold).toBe(0);
      expect(p.inventory).toContain('ball:present');
    } else {
      expect(() => buy(p, stats, 'ball:present', seasons)).toThrow('out of season');
      expect(stats.gold).toBe(110);
      expect(p.inventory).not.toContain('ball:present');
    }
  });

  it('preserves ownership across reload and allows equipping and Random all year', () => {
    const p = profile();
    buy(p, { ...newProfileStats(), gold: 110 }, 'ball:present', ['christmas']);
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
      expect(levelRewards(29, 30, ['christmas']).items).toContain('ball:present');
      expect(milestoneItemsUpTo(30, ['christmas'])).toContain('ball:present');
    } finally { delete milestones[30]; }
  });
});
