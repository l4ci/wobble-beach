import { SAVE_COUNTER_MAX, SAVE_GOLD_MAX, SAVE_REWARD_STREAK_MAX, SAVE_XP_MAX, SYNC_FIRST_GOLD_MAX, SYNC_FIRST_XP_MAX, SYNC_GOLD_PER_DAY_MAX, SYNC_XP_PER_DAY_MAX } from '../config/save-limits';
import type { ProfileStats } from '../config/types';
import { itemById } from '../data/items';
import { LEGACY_MILESTONE_LEVELS } from '../data/level-rewards';
import { levelFor } from '../profile/level';

const DAY_MS = 86_400_000;

/** Clamp decoded stats in place to the plausibility bounds; honest values never change. */
export function clampStats(st: ProfileStats): void {
  st.xp = Math.min(st.xp, SAVE_XP_MAX);
  // Gold never exceeds lifetime earnings (`goldEarned`, absent = 0): every payout goes through applyAward, which raises both. Maintainer decision: strict, legacy gold from before the counter (2026-11-12) is accepted as lost.
  st.gold = Math.min(st.gold, SAVE_GOLD_MAX, st.goldEarned ?? 0);
  for (const [k, v] of Object.entries(st)) if (typeof v === 'number' && k !== 'xp' && k !== 'gold' && k !== 'botWatchSeconds' && k !== 'rewardStreak' && k !== 'rewardLevel' && k !== 'goldEarned') (st as unknown as Record<string, number>)[k] = Math.min(v, SAVE_COUNTER_MAX);
  st.botWins = st.botWins.map(n => Math.min(n, SAVE_COUNTER_MAX)) as ProfileStats['botWins'];
  for (const k of Object.keys(st.secret)) st.secret[k] = Math.min(st.secret[k]!, SAVE_COUNTER_MAX);
  if (st.rewardStreak !== undefined) st.rewardStreak = Math.min(st.rewardStreak, SAVE_REWARD_STREAK_MAX);
  if (st.rewardLevel !== undefined) st.rewardLevel = Math.min(st.rewardLevel, SAVE_REWARD_STREAK_MAX);
  if (st.goldEarned !== undefined) st.goldEarned = Math.min(st.goldEarned, SAVE_GOLD_MAX);
}

/** Names of the fields a decoded save breaks (strict wire check; the client codec clamps instead). */
export function statsViolations(st: ProfileStats): string[] {
  const out: string[] = [];
  const probe = structuredClone(st);
  clampStats(probe);
  for (const k of Object.keys(st) as (keyof ProfileStats)[]) if (JSON.stringify(st[k]) !== JSON.stringify(probe[k])) out.push(k);
  return out;
}

/** Inventory within its ownership thresholds, including hats earned at their original levels before #2324. */
export function dropLockedItems(inventory: readonly string[], xp: number): string[] {
  const level = levelFor(xp);
  return inventory.filter(id => { const lv = itemById(id)?.level; return lv === undefined || Math.min(lv, LEGACY_MILESTONE_LEVELS[id] ?? lv) <= level; });
}

/** Server-time baseline a stats document's growth is measured against. It stays fixed while a day has not passed, so many small pushes cannot each earn a fresh allowance. */
export interface GrowthBase { at: number; gold: number; xp: number; earned: number }

/**
 * One growth check at server time `now`. Returns the baseline to store when `next` is plausible, else null.
 * Without a baseline the absolute first-push ceilings apply. Otherwise gold and XP may rise by SYNC_*_PER_DAY_MAX per elapsed day (at least one)
 * above the baseline, and gold only as far as `goldEarned` rose. The baseline moves to `next` only once a day has passed; before that it can only
 * ratchet down, so growth over any window stays within the daily limits (plus the one day the window started in).
 */
export function growthStep(base: GrowthBase | null, next: ProfileStats, now: number): GrowthBase | null {
  const earned = next.goldEarned ?? 0;
  if (!base) return next.gold > SYNC_FIRST_GOLD_MAX || next.xp > SYNC_FIRST_XP_MAX ? null : { at: now, gold: next.gold, xp: next.xp, earned };
  const elapsed = Math.max(0, now - base.at);
  const days = Math.max(1, elapsed / DAY_MS);
  const gold = next.gold - base.gold;
  if (gold > SYNC_GOLD_PER_DAY_MAX * days || gold > Math.max(0, earned - base.earned) || next.xp - base.xp > SYNC_XP_PER_DAY_MAX * days) return null;
  if (elapsed >= DAY_MS) return { at: now, gold: next.gold, xp: next.xp, earned };
  return { at: base.at, gold: Math.min(base.gold, next.gold), xp: Math.min(base.xp, next.xp), earned: Math.min(base.earned, earned) };
}

/** Baseline for a save the user adopts on purpose (account `select`): only the absolute ceilings apply, so an honest save is never refused for what it holds. */
export const adoptBase = (next: ProfileStats, now: number): GrowthBase | null => growthStep(null, next, now);
