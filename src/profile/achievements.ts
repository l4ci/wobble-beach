import { ACH } from '../data/achievements';
import type { AchievementDef, AchievementIconId, OwnedCounts } from '../data/achievements';
import type { ProfileStats } from '../config/types';
import { t } from '../i18n';
import { ACH_HIDDEN_GOLD, ACH_TIER_GOLD, ACH_UNPAID } from '../data/economy';
import { applyAward } from './economy';

/** For callers whose action cannot change the inventory: both snapshots then read 0. */
const NO_OWNED: OwnedCounts = { wardrobe: 0, sets: 0 };

/** `gold`: the claimable gold of the tier (0 for an achievement that pays none). */
export interface AchievementUnlock { id: string; tier: number; title: string; icon: AchievementIconId; sub: string; gold: number }

/** `owned`: inventory counts (data/achievements `ownedCounts`). Callers whose action cannot change the inventory may omit them: both snapshots then read 0. */
export function achTier(a: AchievementDef, st: ProfileStats, owned: OwnedCounts = NO_OWNED): number {
  let t = 0;
  const v = a.val(st, owned);
  for (const [n] of a.tiers) if (v >= n) t++;
  return t;
}

/** Current tier per achievement id; snapshot it before a stat mutation and diff afterwards with unlocksBetween. */
export function achTiers(st: ProfileStats, owned: OwnedCounts = NO_OWNED): Record<string, number> {
  return Object.fromEntries(ACH.map(a => [a.id, achTier(a, st, owned)]));
}

/** Tiers reached since the `before` snapshot, in legacy order. No toast, no save, nothing persisted. */
export function unlocksBetween(before: Record<string, number>, st: ProfileStats, name: string, withName: boolean, owned: OwnedCounts = NO_OWNED): AchievementUnlock[] {
  const out: AchievementUnlock[] = [];
  for (const a of ACH) {
    const reached = achTier(a, st, owned), had = Number(before[a.id]) || 0;
    for (let tier = had; tier < reached; tier++) {
      const [threshold, title] = a.tiers[tier]!;   // tier < reached <= tiers.length
      const who = withName ? name + ' · ' : '';
      const sub = who + (a.hidden ? t('screens.ach.secretUnlocked') : `${a.name} · ${a.fmt ? a.fmt(threshold) : threshold}`);
      out.push({ id: a.id, tier: tier + 1, title, icon: a.ic, sub, gold: achTierGold(a, tier + 1) });
    }
  }
  return out;
}

/**
 * The catalogue with recently reached achievements first (given order, newest first); the rest keep catalogue order.
 * A still-locked hidden achievement never moves up, so its slot gives nothing away.
 */
export function recentFirst(defs: readonly AchievementDef[], recentIds: readonly string[], st: ProfileStats, owned: OwnedCounts = NO_OWNED): AchievementDef[] {
  const movable = (a: AchievementDef): boolean => !a.hidden || achTier(a, st, owned) > 0;
  const byId = new Map(defs.map(a => [a.id, a]));
  const first = [...new Set(recentIds)].map(id => byId.get(id)).filter((a): a is AchievementDef => !!a && movable(a));
  return [...first, ...defs.filter(a => !first.includes(a))];
}

/** Filter of the achievements tab: the three row states (done, in progress, locked) plus All. */
export type AchFilter = 'all' | 'done' | 'progress' | 'locked';
export type AchStatus = Exclude<AchFilter, 'all'>;

/** Row state of an achievement: every tier reached, some tiers reached, or none (a hidden, undiscovered one too). */
export function achStatus(a: AchievementDef, st: ProfileStats, owned: OwnedCounts = NO_OWNED): AchStatus {
  const tier = achTier(a, st, owned);
  return tier >= a.tiers.length ? 'done' : tier > 0 ? 'progress' : 'locked';
}

/** The achievements a filter keeps, in the given order. */
export function filterAchievements(defs: readonly AchievementDef[], filter: AchFilter, st: ProfileStats, owned: OwnedCounts = NO_OWNED): AchievementDef[] {
  return filter === 'all' ? [...defs] : defs.filter(a => achStatus(a, st, owned) === filter);
}

/** Gold of tier `tier` (1-based) of `a` (data/economy `ACH_TIER_GOLD`); an unpaid achievement pays 0. */
export function achTierGold(a: AchievementDef, tier: number): number {
  if (ACH_UNPAID.includes(a.id) || tier < 1 || tier > a.tiers.length) return 0;
  return a.hidden ? ACH_HIDDEN_GOLD : ACH_TIER_GOLD[Math.min(tier, ACH_TIER_GOLD.length) - 1]!;
}

/** Claimed tier of `a`: the stored field, never above the tier count; absent reads 0, so an old save can claim every reached tier. */
export function achClaimed(a: AchievementDef, st: ProfileStats): number {
  return Math.min(st.achClaims?.[a.id] ?? 0, a.tiers.length);
}

/** Gold of every reached tier of `a` that was not claimed yet. */
export function achOpenGold(a: AchievementDef, st: ProfileStats, owned: OwnedCounts = NO_OWNED): number {
  let gold = 0;
  for (let tier = achClaimed(a, st) + 1; tier <= achTier(a, st, owned); tier++) gold += achTierGold(a, tier);
  return gold;
}

/**
 * Highest tier of achievement `id` a claim stored in `st` may hold when only the statistics are known (the sync merge):
 * the reached tier for an achievement the statistics decide, the tier count for one the inventory decides (`fromInventory`),
 * because the inventory lives in the profile document and is not there to check. 0 for an unknown id.
 */
export function claimCeiling(id: string, st: ProfileStats): number {
  const a = ACH.find(x => x.id === id);
  return !a ? 0 : a.fromInventory ? a.tiers.length : achTier(a, st);
}

/** Gold of the tiers above `from` up to and including `to` of achievement `id`; 0 for an unknown id. The sync merge pays a claim made only on the losing device with it. */
export function claimGoldBetween(id: string, from: number, to: number): number {
  const a = ACH.find(x => x.id === id);
  let gold = 0;
  if (a) for (let tier = Math.max(0, from) + 1; tier <= Math.min(to, a.tiers.length); tier++) gold += achTierGold(a, tier);
  return gold;
}

/** Achievements with gold to claim; one claim button each. */
export function openClaimCount(st: ProfileStats, owned: OwnedCounts = NO_OWNED): number {
  return ACH.filter(a => achOpenGold(a, st, owned) > 0).length;
}

/** Claims every open tier of achievement `id` at once: pays their sum through `applyAward` and stores the reached tier as claimed. Returns the gold paid. */
export function claimAchievement(st: ProfileStats, id: string, owned: OwnedCounts = NO_OWNED): number {
  const a = ACH.find(x => x.id === id);
  const gold = a ? achOpenGold(a, st, owned) : 0;
  if (!a || gold <= 0) return 0;
  st.achClaims = { ...st.achClaims, [id]: achTier(a, st, owned) };
  applyAward(st, { gold, xp: 0 });
  return gold;
}
