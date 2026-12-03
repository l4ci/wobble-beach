import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../visual/presets';
import { newProfileStats } from '../../../src/profile/model';
import { openClaimCount } from '../../../src/profile/achievements';

describe('account conflict visual fixture', () => {
  it('has no unrelated achievement claims, regardless of reward-read timing', () => {
    const root = JSON.parse(PRESETS.playerConflict['bv.accounts.v1']);
    const saved = root.accounts.acc1.collection.find((doc: { key: string }) => doc.key === 'stats:p1').body;
    const stats = { ...newProfileStats(), ...saved };
    // Missing credentials can move the economy from waiting to local during boot. Both states must paint the same badge.
    expect(openClaimCount(stats)).toBe(0);
    expect(openClaimCount(stats, undefined, null)).toBe(0);
    expect(openClaimCount(stats, undefined, {})).toBe(0);
  });
});
