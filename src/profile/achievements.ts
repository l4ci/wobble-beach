import { ACH } from '../data/achievements';
import type { AchievementDef, AchievementIconId } from '../data/achievements';
import type { ProfileStats } from '../config/types';
import { t } from '../i18n';

export interface AchievementUnlock { id: string; tier: number; title: string; icon: AchievementIconId; sub: string }

/** `wardrobe`: paid cosmetics owned (data/items `wardrobeOwned`). Callers whose action cannot change the inventory may omit it: both snapshots then read 0. */
export function achTier(a: AchievementDef, st: ProfileStats, wardrobe = 0): number {
  let t = 0;
  const v = a.val(st, wardrobe);
  for (const [n] of a.tiers) if (v >= n) t++;
  return t;
}

/** Current tier per achievement id; snapshot it before a stat mutation and diff afterwards with unlocksBetween. */
export function achTiers(st: ProfileStats, wardrobe = 0): Record<string, number> {
  return Object.fromEntries(ACH.map(a => [a.id, achTier(a, st, wardrobe)]));
}

/** Tiers reached since the `before` snapshot, in legacy order. No toast, no save, nothing persisted. */
export function unlocksBetween(before: Record<string, number>, st: ProfileStats, name: string, withName: boolean, wardrobe = 0): AchievementUnlock[] {
  const out: AchievementUnlock[] = [];
  for (const a of ACH) {
    const reached = achTier(a, st, wardrobe), had = Number(before[a.id]) || 0;
    for (let tier = had; tier < reached; tier++) {
      const [threshold, title] = a.tiers[tier]!;   // tier < reached <= tiers.length
      const who = withName ? name + ' · ' : '';
      const sub = who + (a.hidden ? t('screens.ach.secretUnlocked') : `${a.name} · ${a.fmt ? a.fmt(threshold) : threshold}`);
      out.push({ id: a.id, tier: tier + 1, title, icon: a.ic, sub });
    }
  }
  return out;
}

/**
 * The catalogue with recently reached achievements first (given order, newest first); the rest keep catalogue order.
 * A still-locked hidden achievement never moves up, so its slot gives nothing away.
 */
export function recentFirst(defs: readonly AchievementDef[], recentIds: readonly string[], st: ProfileStats, wardrobe = 0): AchievementDef[] {
  const movable = (a: AchievementDef): boolean => !a.hidden || achTier(a, st, wardrobe) > 0;
  const byId = new Map(defs.map(a => [a.id, a]));
  const first = [...new Set(recentIds)].map(id => byId.get(id)).filter((a): a is AchievementDef => !!a && movable(a));
  return [...first, ...defs.filter(a => !first.includes(a))];
}

/** Filter of the achievements tab: the three row states (done, in progress, locked) plus All. */
export type AchFilter = 'all' | 'done' | 'progress' | 'locked';
export type AchStatus = Exclude<AchFilter, 'all'>;

/** Row state of an achievement: every tier reached, some tiers reached, or none (a hidden, undiscovered one too). */
export function achStatus(a: AchievementDef, st: ProfileStats, wardrobe = 0): AchStatus {
  const tier = achTier(a, st, wardrobe);
  return tier >= a.tiers.length ? 'done' : tier > 0 ? 'progress' : 'locked';
}

/** The achievements a filter keeps, in the given order. */
export function filterAchievements(defs: readonly AchievementDef[], filter: AchFilter, st: ProfileStats, wardrobe = 0): AchievementDef[] {
  return filter === 'all' ? [...defs] : defs.filter(a => achStatus(a, st, wardrobe) === filter);
}
