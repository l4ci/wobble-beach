import { describe, expect, it } from 'vitest';
import { newProfileStats } from '../../../src/profile/model';
import type { ProfileStats } from '../../../src/config/types';
import { reconcileClaimGold } from '../../../src/profile/claim-reconciliation';
import { claimAchievement } from '../../../src/profile/achievements';
import { ACH } from '../../../src/data/achievements';
import { mergeStats } from '../../../src/storage/sync-core';

describe('claim gold reconciliation', () => {
  const stats = (gold: number, achClaims?: Record<string, number>): ProfileStats => ({ ...newProfileStats(), games: 5000, secret: { sun: 10 }, gold, goldEarned: gold, ...(achClaims ? { achClaims } : {}) });
  const merge = (winner: ProfileStats, loser: ProfileStats): ProfileStats => {
    const merged = mergeStats(winner, loser) ?? winner;
    const before = structuredClone([winner, loser, merged]);
    const out = reconcileClaimGold(winner, merged);
    expect([winner, loser, merged]).toEqual(before);
    return out;
  };
  it('only the losing device claimed: pays its table gold into gold and lifetime gold', () => {
    expect(merge(stats(0), stats(20, { games: 1 }))).toMatchObject({ gold: 20, goldEarned: 20, achClaims: { games: 1 } });
  });
  it('a higher losing claim pays only the tiers above the winning claim', () => {
    expect(merge(stats(20, { games: 1 }), stats(170, { games: 3 }))).toMatchObject({ gold: 170, goldEarned: 170, achClaims: { games: 3 } });
  });
  it('gold the gold-earned achievement pays in a merge never counts toward its next tier (#2937)', () => {
    const loser = stats(4990);
    expect(claimAchievement(loser, 'goldearned')).toBe(20);
    expect(loser).toMatchObject({ goldEarned: 5010, achOwnGold: 20 });
    const out = merge(stats(4990), loser);
    expect(out).toMatchObject({ goldEarned: 5010, achOwnGold: 20, achClaims: { goldearned: 1 } });
    expect(ACH.find(a => a.id === 'goldearned')!.val(out)).toBe(4990);
  });
  it('both devices claimed the same tier: the winning balance stays, in either direction', () => {
    const a = stats(20, { games: 1 }), b = stats(7, { games: 1 });
    expect(merge(a, b)).toEqual(a);
    expect(merge(b, a)).toEqual(b);
  });
  it('different achievements keep both claims and both payouts', () => {
    expect(merge(stats(20, { games: 1 }), { ...stats(25, { sun: 1 }), achLowFrom: { sun: 0 } })).toMatchObject({ gold: 45, goldEarned: 45, achClaims: { games: 1, sun: 1 } });
  });
  it('a crafted unearned claim pays zero and does not merge', () => {
    const crafted = { ...newProfileStats(), achClaims: { games: 99, sun: 99, nope: 5 } };
    expect(merge(stats(0), crafted)).toEqual(stats(0));
  });
  it('a losing claim counts only up to its own reached tier', () => {
    const loser = { ...newProfileStats(), games: 10, achClaims: { games: 99 } };
    expect(merge(newProfileStats(), loser)).toMatchObject({ gold: 20, goldEarned: 20, achClaims: { games: 1 } });
  });
  it('inventory claim: wardrobe tier 2 pays 70 even with empty statistics', () => {
    const loser = { ...newProfileStats(), gold: 70, goldEarned: 70, achClaims: { wardrobe: 2 } };
    expect(merge(newProfileStats(), loser)).toMatchObject({ gold: 70, goldEarned: 70, achClaims: { wardrobe: 2 } });
  });
  it('inventory claims are still capped at the catalogue tier count', () => {
    const tiers = ACH.find(a => a.id === 'wardrobe')!.tiers.length;
    expect(merge(newProfileStats(), { ...newProfileStats(), achClaims: { wardrobe: 99 } })).toMatchObject({ gold: 370, achClaims: { wardrobe: tiers } });
  });
  it('a reported claim keeps the gold it was paid: the old amount before #2937, the lower one after', () => {
    const old = { ...stats(170, { reactions: 3 }), secret: { reactions: 9_999, sun: 10 } }, open = { ...stats(0), secret: old.secret };
    expect(merge(stats(0), old)).toMatchObject({ gold: 170, goldEarned: 170 });
    const low = structuredClone(open);
    expect(claimAchievement(low, 'sun')).toBe(25);
    expect(merge(stats(0), low)).toMatchObject({ gold: 25, goldEarned: 25 });
    const both = structuredClone(old);
    expect(claimAchievement(both, 'reactions')).toBe(10);
    expect(merge(stats(0), both)).toMatchObject({ gold: 180, goldEarned: 180 });
    const merged = merge(low, both);
    expect(merged).toMatchObject({ gold: 205, achClaims: { sun: 1, reactions: 4 } });
    expect(merge(merged, low)).toEqual(merged);
    expect(merge(merged, both)).toEqual(merged);
  });
  it('a second merge adds nothing', () => {
    const winner = stats(20, { games: 1 }), loser = stats(50, { sun: 1 });
    const first = merge(winner, loser);
    expect(merge(first, winner)).toEqual(first);
    expect(merge(first, loser)).toEqual(first);
  });
});
