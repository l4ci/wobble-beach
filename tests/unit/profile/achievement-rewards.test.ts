import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';
import { achClaimed, achOpenGold, achTierGold, achTiers, claimAchievement, openClaimCount, unlocksBetween } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';
import { decodeStats, encodeStats } from '../../../src/storage/stats-codec';
import type { ProfileStats } from '../../../src/config/types';

const def = (id: string) => ACH.find(a => a.id === id)!;
const stats = (patch: Partial<ProfileStats>): ProfileStats => Object.assign(newProfileStats(), patch);

describe('achievement tier gold (#1406)', () => {
  it('pays 20, 50, 100 and 200 by tier position, 50 for a hidden achievement and nothing for goldearned', () => {
    expect([1, 2, 3, 4].map(n => achTierGold(def('games'), n))).toEqual([20, 50, 100, 200]);
    expect(achTierGold(def('sun'), 1)).toBe(50);
    expect([1, 2, 3, 4].map(n => achTierGold(def('goldearned'), n))).toEqual([0, 0, 0, 0]);
  });

  it('all tiers together pay 6,220 gold (6,590 by the table, less the 370 goldearned would have paid)', () => {
    const total = ACH.reduce((n, a) => n + a.tiers.reduce((m, _t, i) => m + achTierGold(a, i + 1), 0), 0);
    expect(total).toBe(6220);
  });
});

describe('claimAchievement', () => {
  it('a reached tier from an old save (no claimed field) is claimable once and pays to gold and lifetime gold', () => {
    const st = stats({ games: 10, gold: 5, goldEarned: 5 });
    expect(st.achClaims).toBeUndefined();
    expect(achOpenGold(def('games'), st)).toBe(20);
    expect(claimAchievement(st, 'games')).toBe(20);
    expect([st.gold, st.goldEarned, achClaimed(def('games'), st)]).toEqual([25, 25, 1]);
    expect(claimAchievement(st, 'games')).toBe(0);
    expect([st.gold, st.goldEarned]).toEqual([25, 25]);
  });

  it('one press claims every open tier of the achievement and pays their sum', () => {
    const st = stats({ games: 5000 });
    expect(achOpenGold(def('games'), st)).toBe(370);
    expect(claimAchievement(st, 'games')).toBe(370);
    expect(st.achClaims).toEqual({ games: 4 });
    expect(st.gold).toBe(370);
  });

  it('a later tier opens again after an earlier claim and pays only its own amount', () => {
    const st = stats({ games: 10 });
    claimAchievement(st, 'games');
    st.games = 5000;
    expect(achOpenGold(def('games'), st)).toBe(350);
    expect(claimAchievement(st, 'games')).toBe(350);
  });

  it('goldearned shows no open gold and a claim pays nothing', () => {
    const st = stats({ goldEarned: 100000, gold: 0 });
    expect(achOpenGold(def('goldearned'), st)).toBe(0);
    expect(claimAchievement(st, 'goldearned')).toBe(0);
    expect(st.gold).toBe(0);
    expect(st.achClaims).toBeUndefined();
  });

  it('wardrobe and sets pay like the others, from the inventory counts', () => {
    const st = stats({});
    expect(achOpenGold(def('sets'), st, { wardrobe: 0, sets: 1 })).toBe(20);
    expect(claimAchievement(st, 'wardrobe', { wardrobe: 5, sets: 0 })).toBe(20);
    expect(claimAchievement(st, 'sets', { wardrobe: 5, sets: 1 })).toBe(20);
    expect(st.gold).toBe(40);
  });

  it('an unknown id pays nothing', () => {
    const st = stats({ games: 5000 });
    expect(claimAchievement(st, 'nope')).toBe(0);
    expect(st.gold).toBe(0);
  });

  it('a claimed tier never pays again after a reload', () => {
    const st = stats({ games: 5000 });
    claimAchievement(st, 'games');
    const reloaded = decodeStats(encodeStats(st));
    expect(achOpenGold(def('games'), reloaded)).toBe(0);
    expect(claimAchievement(reloaded, 'games')).toBe(0);
  });
});

describe('openClaimCount', () => {
  it('counts achievements with gold to claim and reaches 0 once all are claimed', () => {
    const st = stats({ games: 10, wins: 1, goldEarned: 100000, gold: 0 });
    const open = ACH.filter(a => achOpenGold(a, st) > 0).map(a => a.id);
    expect(open).toContain('games');
    expect(open).not.toContain('goldearned');
    expect(openClaimCount(st)).toBe(open.length);
    for (const id of open) claimAchievement(st, id);
    expect(openClaimCount(st)).toBe(0);
  });
});

describe('unlocksBetween gold', () => {
  it('carries the tier gold for the toast; goldearned carries 0', () => {
    const before = achTiers(newProfileStats());
    const unlocks = unlocksBetween(before, stats({ games: 199, goldEarned: 500 }), 'Ann', false);
    expect(unlocks.filter(u => u.id === 'games').map(u => u.gold)).toEqual([20, 50]);
    expect(unlocks.find(u => u.id === 'goldearned')?.gold).toBe(0);
  });
});

describe('fromInventory flag', () => {
  it('marks exactly the achievements whose value reads the inventory counts', () => {
    const st = newProfileStats(), many = { wardrobe: 999, sets: 999 };
    const reads = ACH.filter(a => a.val(st, many) !== a.val(st)).map(a => a.id);
    expect(ACH.filter(a => a.fromInventory).map(a => a.id)).toEqual(reads);
    expect(reads).toEqual(['wardrobe', 'sets']);
  });
});
