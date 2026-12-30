import { ACH } from '../data/achievements';
import type { AchievementDef, AchievementIconId, OwnedCounts } from '../data/achievements';
import type { ProfileStats } from '../config/types';
import { t } from '../i18n';
import { achReported, achTier, achTierGold } from '../data/achievement-tiers';
import { applyAward } from './economy';

/** For stats-only catalogue queries with no inventory available. Mutation callers supply ownership explicitly. */
const NO_OWNED: OwnedCounts = { wardrobe: 0, sets: 0 };

/** `gold`: the claimable gold of the tier (0 for an achievement that pays none). `title` and `sub` read late texts (#3122): the toast asks for them first. */
export interface AchievementUnlock { id: string; tier: number; readonly title: string; icon: AchievementIconId; readonly sub: string; gold: number }

/** Reached tier and tier gold come from the tier table the server shares (#1409). */
export { achTier, achTierGold };

/** Current tier per achievement id, also used to seed claimed tiers in catalogue fixtures. Mutations use mutateWithUnlocks. */
export function achTiers(st: ProfileStats, owned: OwnedCounts): Record<string, number> {
  return Object.fromEntries(ACH.map(a => [a.id, achTier(a, st, owned)]));
}

/** Tiers reached since the `before` snapshot, in legacy order. No toast, no save, nothing persisted. */
function unlocksBetween(before: Record<string, number>, st: ProfileStats, name: string, withName: boolean, owned: OwnedCounts): AchievementUnlock[] {
  const out: AchievementUnlock[] = [];
  for (const a of ACH) {
    const reached = achTier(a, st, owned), had = Number(before[a.id]) || 0;
    for (let tier = had; tier < reached; tier++) {
      const threshold = a.thresholds[tier]!;   // tier < reached <= thresholds.length
      const who = withName ? name + ' · ' : '';
      out.push({
        id: a.id, tier: tier + 1, icon: a.ic, gold: achTierGold(a, tier + 1),
        get title() { return a.tiers[tier]![1]; },
        get sub() { return who + (a.hidden ? t('screens.ach.secretUnlocked') : `${a.name} · ${a.fmt ? a.fmt(threshold) : threshold}`); },
      });
    }
  }
  return out;
}

/** Live readers are sampled before and after the mutation; ownership has no implicit zero-count fallback. */
export interface AchievementMutation {
  stats(): ProfileStats;
  owned(): OwnedCounts;
  name: string;
  withName: boolean;
}

interface MutationUnlocks<T> { result: T; unlocks: AchievementUnlock[] }

export function mutateWithUnlocks<T>(context: AchievementMutation, mutate: (st: ProfileStats, owned: OwnedCounts) => Promise<T>, shouldDiff?: (result: T) => boolean): Promise<MutationUnlocks<T>>;
export function mutateWithUnlocks<T>(context: AchievementMutation, mutate: (st: ProfileStats, owned: OwnedCounts) => T, shouldDiff?: (result: T) => boolean): MutationUnlocks<T>;
/**
 * Runs one mutation and returns its result and crossed tiers in catalogue order. The same ownership reader supplies both
 * snapshots, so a purchase or milestone grant is measured before it changes the inventory. An async mutation is diffed only
 * after it resolves; the stats reader then sees the current document, including a replacement made while awaiting a claim.
 * `shouldDiff` retains result-dependent boundaries: an unpaid/unsaved claim returning zero need not re-read stats at all.
 * Callers still decide whether to persist and announce.
 */
export function mutateWithUnlocks<T>(context: AchievementMutation, mutate: (st: ProfileStats, owned: OwnedCounts) => T | Promise<T>, shouldDiff: (result: T) => boolean = () => true): MutationUnlocks<T> | Promise<MutationUnlocks<T>> {
  const st = context.stats(), owned = context.owned(), before = achTiers(st, owned);
  const finish = (result: T): MutationUnlocks<T> => ({
    result, unlocks: shouldDiff(result) ? unlocksBetween(before, context.stats(), context.name, context.withName, context.owned()) : [],
  });
  const result = mutate(st, owned);
  return result instanceof Promise ? result.then(finish) : finish(result);
}

/**
 * Actionable rewards first, then progress toward the next tier, completed, untouched and undiscovered.
 * Progress is the fraction of the current tier interval, matching the row's progress bar. Ties keep catalogue order.
 * Undefined reward tiers use local rewards; null waits for server confirmation.
 */
export function orderAchievements(defs: readonly AchievementDef[], st: ProfileStats, owned: OwnedCounts = NO_OWNED, rewardTiers?: Readonly<Record<string, number>> | null): AchievementDef[] {
  return defs.map((a, index) => {
    const tier = achTier(a, st, owned), value = a.val(st, owned);
    const hidden = a.hidden && tier === 0, complete = tier >= a.thresholds.length;
    const rewardTier = rewardTiers === undefined ? undefined : rewardTiers === null ? null : rewardTiers[a.id] ?? 0;
    const group = hidden ? 4 : achOpenGold(a, st, owned, rewardTier) > 0 ? 0 : complete ? 2 : tier > 0 || value > 0 ? 1 : 3;
    const previous = tier > 0 ? a.thresholds[tier - 1]! : 0;
    const progress = group === 1 ? (value - previous) / (a.thresholds[tier]! - previous) : 0;
    return { a, index, group, progress };
  }).sort((a, b) => a.group - b.group || b.progress - a.progress || a.index - b.index).map(row => row.a);
}

/** Recently reached achievements first (newest first), followed by the grouped list. Undiscovered rows stay last. */
export function recentFirst(defs: readonly AchievementDef[], recentIds: readonly string[], st: ProfileStats, owned: OwnedCounts = NO_OWNED, rewardTiers?: Readonly<Record<string, number>> | null): AchievementDef[] {
  const movable = (a: AchievementDef): boolean => !a.hidden || achTier(a, st, owned) > 0;
  const byId = new Map(defs.map(a => [a.id, a]));
  const first = [...new Set(recentIds)].map(id => byId.get(id)).filter((a): a is AchievementDef => !!a && movable(a));
  return [...first, ...orderAchievements(defs, st, owned, rewardTiers).filter(a => !first.includes(a))];
}

/** Filter of the achievements tab: the three row states (done, in progress, locked) plus All. */
export type AchFilter = 'all' | 'done' | 'progress' | 'locked';
export type AchStatus = Exclude<AchFilter, 'all'>;

/** Row state of an achievement: every tier reached, some tiers reached, or none (a hidden, undiscovered one too). */
export function achStatus(a: AchievementDef, st: ProfileStats, owned: OwnedCounts = NO_OWNED): AchStatus {
  const tier = achTier(a, st, owned);
  return tier >= a.thresholds.length ? 'done' : tier > 0 ? 'progress' : 'locked';
}

/** The achievements a filter keeps, in the given order. */
export function filterAchievements(defs: readonly AchievementDef[], filter: AchFilter, st: ProfileStats, owned: OwnedCounts = NO_OWNED): AchievementDef[] {
  return filter === 'all' ? [...defs] : defs.filter(a => achStatus(a, st, owned) === filter);
}

/** Claimed tier of `a`: the stored field, never above the tier count; absent reads 0, so an old save can claim every reached tier. */
export function achClaimed(a: AchievementDef, st: ProfileStats): number {
  return Math.min(st.achClaims?.[a.id] ?? 0, a.thresholds.length);
}

/** Gold of unclaimed reached tiers, capped by the server tier when supplied; null means unknown (no claim yet). `kept`: see `achTierGold`. */
export function achOpenGold(a: AchievementDef, st: ProfileStats, owned: OwnedCounts = NO_OWNED, rewardTier?: number | null, kept = 0): number {
  const reached = achTier(a, st, owned), ceiling = rewardTier === undefined ? reached : Math.min(reached, rewardTier ?? 0);
  return tierGold(a, achClaimed(a, st), ceiling, kept);
}

/** Gold of the tiers of `a` above `from` up to and including `to`. */
function tierGold(a: AchievementDef, from: number, to: number, kept = 0): number {
  let gold = 0;
  for (let tier = from + 1; tier <= to; tier++) gold += achTierGold(a, tier, kept);
  return gold;
}

/**
 * Highest tier of achievement `id` a claim stored in `st` may hold when only the statistics are known (the sync merge):
 * the reached tier for an achievement the statistics decide, the tier count for one the inventory decides (`fromInventory`),
 * because the inventory lives in the profile document and is not there to check. 0 for an unknown id.
 */
export function claimCeiling(id: string, st: ProfileStats): number {
  const a = ACH.find(x => x.id === id);
  return !a ? 0 : a.fromInventory ? a.thresholds.length : achTier(a, st);
}

/** Gold of the tiers above `from` up to and including `to` of achievement `id`; 0 for an unknown id. Claim reconciliation pays a claim made only on the losing device with it. */
export function claimGoldBetween(id: string, from: number, to: number, kept = 0): number {
  const a = ACH.find(x => x.id === id);
  return a ? tierGold(a, Math.max(0, from), Math.min(to, a.thresholds.length), kept) : 0;
}

/** Achievements with gold to claim; one claim button each. Undefined tiers use local rewards, null waits for the server. */
export function openClaimCount(st: ProfileStats, owned: OwnedCounts = NO_OWNED, rewardTiers?: Readonly<Record<string, number>> | null): number {
  if (rewardTiers === null) return 0;
  return ACH.filter(a => achOpenGold(a, st, owned, rewardTiers === undefined ? undefined : rewardTiers[a.id] ?? 0) > 0).length;
}

/** Claims every open tier of achievement `id` at once: pays their sum through `applyAward` and stores the reached tier as claimed. Returns the gold paid. */
export function claimAchievement(st: ProfileStats, id: string, owned: OwnedCounts = NO_OWNED): number {
  const a = ACH.find(x => x.id === id);
  const gold = a ? achOpenGold(a, st, owned) : 0;
  if (!a || gold <= 0) return 0;
  if (achReported(id)) st.achLowFrom = { [id]: achClaimed(a, st), ...st.achLowFrom };
  st.achClaims = { ...st.achClaims, [id]: achTier(a, st, owned) };
  if (id === 'goldearned') st.achOwnGold = (st.achOwnGold ?? 0) + gold;
  applyAward(st, { gold, xp: 0 });
  return gold;
}
