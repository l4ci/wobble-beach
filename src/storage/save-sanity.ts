import { SAVE_COUNTER_MAX, SAVE_LEGACY_GOLD_ALLOWANCE, SAVE_REWARD_STREAK_MAX, SAVE_XP_MAX, SYNC_GOLD_PER_DAY_MAX, SYNC_XP_PER_DAY_MAX } from '../config/save-limits';
import type { ProfileStats } from '../config/types';
import { itemById } from '../data/items';
import { levelFor } from '../profile/economy';

const DAY_MS = 86_400_000;

/** Highest gold a save may hold: lifetime earnings plus the legacy allowance. Unbounded while `goldEarned` is absent (pre-counter saves). */
export const goldCeiling = (st: Pick<ProfileStats, 'goldEarned'>): number => st.goldEarned === undefined ? Infinity : st.goldEarned + SAVE_LEGACY_GOLD_ALLOWANCE;

/** Clamp decoded stats in place to the plausibility bounds; honest values never change. */
export function clampStats(st: ProfileStats): void {
  st.xp = Math.min(st.xp, SAVE_XP_MAX);
  st.gold = Math.min(st.gold, goldCeiling(st));
  for (const [k, v] of Object.entries(st)) if (typeof v === 'number' && k !== 'xp' && k !== 'gold' && k !== 'botWatchSeconds' && k !== 'rewardStreak' && k !== 'rewardLevel' && k !== 'goldEarned') (st as unknown as Record<string, number>)[k] = Math.min(v, SAVE_COUNTER_MAX);
  st.botWins = st.botWins.map(n => Math.min(n, SAVE_COUNTER_MAX)) as ProfileStats['botWins'];
  for (const k of Object.keys(st.secret)) st.secret[k] = Math.min(st.secret[k]!, SAVE_COUNTER_MAX);
  if (st.rewardStreak !== undefined) st.rewardStreak = Math.min(st.rewardStreak, SAVE_REWARD_STREAK_MAX);
  if (st.rewardLevel !== undefined) st.rewardLevel = Math.min(st.rewardLevel, SAVE_REWARD_STREAK_MAX);
  if (st.goldEarned !== undefined) st.goldEarned = Math.min(st.goldEarned, Number.MAX_SAFE_INTEGER);
}

/** Names of the fields a decoded save breaks (strict wire check; the client codec clamps instead). */
export function statsViolations(st: ProfileStats): string[] {
  const out: string[] = [];
  const probe = structuredClone(st);
  clampStats(probe);
  for (const k of Object.keys(st) as (keyof ProfileStats)[]) if (JSON.stringify(st[k]) !== JSON.stringify(probe[k])) out.push(k);
  return out;
}

/** Inventory without level-gated items above the level derived from `xp`. */
export function dropLockedItems(inventory: readonly string[], xp: number): string[] {
  const level = levelFor(xp);
  return inventory.filter(id => { const lv = itemById(id)?.level; return lv === undefined || lv <= level; });
}

/** Fields whose growth from `prev` to `next` over `elapsedMs` exceeds the per-day limits (at least one day counts). */
export function growthViolations(prev: ProfileStats, next: ProfileStats, elapsedMs: number): string[] {
  const days = Math.max(1, elapsedMs / DAY_MS);
  const out: string[] = [];
  if (next.gold - prev.gold > SYNC_GOLD_PER_DAY_MAX * days) out.push('gold');
  if (next.xp - prev.xp > SYNC_XP_PER_DAY_MAX * days) out.push('xp');
  return out;
}
