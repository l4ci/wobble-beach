import { SAVE_COUNTER_MAX, SAVE_GOLD_MAX, SAVE_REWARD_STREAK_MAX, SAVE_XP_MAX, SYNC_FIRST_GOLD_MAX, SYNC_FIRST_XP_MAX, SYNC_GOLD_PER_DAY_MAX, SYNC_XP_PER_DAY_MAX } from '../config/save-limits';
import type { ProfileStats } from '../config/types';
import { itemById } from '../data/items';
import { levelFor } from '../profile/level';

const DAY_MS = 86_400_000;

/** Clamp decoded stats in place to the plausibility bounds; honest values never change. Gold is never lowered here: pre-counter gold has no `goldEarned` to match, so the server limits gold growth instead (`growthViolations`). */
export function clampStats(st: ProfileStats): void {
  st.xp = Math.min(st.xp, SAVE_XP_MAX);
  st.gold = Math.min(st.gold, SAVE_GOLD_MAX);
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

/** Inventory without level-gated items above the level derived from `xp`. */
export function dropLockedItems(inventory: readonly string[], xp: number): string[] {
  const level = levelFor(xp);
  return inventory.filter(id => { const lv = itemById(id)?.level; return lv === undefined || lv <= level; });
}

/** Fields of `next` that grew implausibly over `elapsedMs` of server time since `prev` (at least one day counts). Without `prev` the absolute first-push ceilings apply. Gold may rise only as far as `goldEarned` rose. */
export function growthViolations(prev: ProfileStats | null, next: ProfileStats, elapsedMs: number): string[] {
  const out: string[] = [];
  if (!prev) {
    if (next.gold > SYNC_FIRST_GOLD_MAX) out.push('gold');
    if (next.xp > SYNC_FIRST_XP_MAX) out.push('xp');
    return out;
  }
  const days = Math.max(1, elapsedMs / DAY_MS);
  const gold = next.gold - prev.gold;
  if (gold > SYNC_GOLD_PER_DAY_MAX * days || gold > Math.max(0, (next.goldEarned ?? 0) - (prev.goldEarned ?? 0))) out.push('gold');
  if (next.xp - prev.xp > SYNC_XP_PER_DAY_MAX * days) out.push('xp');
  return out;
}
