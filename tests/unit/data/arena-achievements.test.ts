import { expect, it } from 'vitest';
import { ARENAS } from '../../../src/config/arenas';
import { ACH_TIERS, achTier } from '../../../src/data/achievement-tiers';
import { newProfileStats } from '../../../src/profile/model';
import { decodeStats, encodeStats } from '../../../src/storage/stats-codec';

const achievement = (id: string) => ACH_TIERS.find(a => a.id === id)!;

it('counts distinct arenas across saves and ignores duplicates and unknown arenas', () => {
  const st = newProfileStats(), a = achievement('arenas');
  st.secret.arena_unknown = 1;
  for (const [i, id] of ARENAS.entries()) {
    st.secret[`arena_${id}`] = 4;
    expect(achTier(a, decodeStats(encodeStats(st)))).toBe(Math.floor((i + 1) / 3));
  }
});

it('awards each discovery at its threshold and hides the four secret interactions', () => {
  for (const [id, thresholds] of Object.entries({
    coconuts: [5, 10, 200], lanterns: [5, 25, 100], beacon: [1], radio: [1], cactus: [5], windows: [20],
  })) {
    const a = achievement(id), st = newProfileStats();
    expect(!!a.hidden).toBe(thresholds.length === 1);
    for (const [tier, n] of thresholds.entries()) {
      st.secret[id] = n - 1;
      expect(achTier(a, st)).toBe(tier);
      st.secret[id] = n;
      expect(achTier(a, decodeStats(encodeStats(st)))).toBe(tier + 1);
    }
  }
});
