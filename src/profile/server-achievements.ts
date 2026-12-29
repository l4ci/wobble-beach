import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import type { ProfileStats } from '../config/types';
import { ACH_TIERS, achReported, achTier, achTierGold, type OwnedCounts } from '../data/achievement-tiers';

/**
 * The achievements of a profile whose gold the server pays, as the server sees them (#2937). It measures some of them (`serverMeasured`) without
 * the game's numbers, so their progress on this device can be ahead: what is unlocked stays unlocked, only the gold follows the
 * server. This module is part of the first load; what only the achievements screen needs is in `server-counts.ts`.
 */

/** Whether the server measures achievement `id` itself, whatever this device counted. */
export const serverMeasured = (id: string): boolean => /^(rally|comebacks|clean|tours|goldearned|invites|rematch|runwins)$/.test(id);

/** `kept`: the tier up to which each reported achievement pays its amount of before #2937, frozen for the profile at the cutover. */
export type JoinedRewards = AchievementRewardTiers & { kept?: Record<string, number> };
/** The reply with the reported achievements joined into the two tier maps, which carried their kept tiers: every reader needs one tier per achievement. */
export const joinReported = (reply: AchievementRewardTiers): JoinedRewards =>
  ({ ...reply, tiers: { ...reply.tiers, ...reply.reported }, payableTiers: { ...reply.payableTiers, ...reply.reported }, kept: reply.tiers });

/** Achievements with gold to claim on the server: its tier, as far as this device agrees where the game's numbers count, above the account's claims. */
export const serverClaimCount = (st: ProfileStats, owned: OwnedCounts, reply: AchievementRewardTiers): number =>
  ACH_TIERS.filter(a => Math.min(reply.tiers[a.id] ?? 0, serverMeasured(a.id) ? Infinity : achTier(a, st, owned)) > Math.max(st.achClaims?.[a.id] ?? 0, reply.claimed?.[a.id] ?? 0)).length;

/** Counted one by one: the match or tournament that just ended is not in the reply yet, but the server counts it too. */
const ONE_MORE: readonly string[] = ['comebacks', 'clean', 'tours', 'runwins'];

/**
 * The gold the server pays for a tier this device just reached, for the unlock notice; 0 when it pays none or is not known to.
 * `reply`: read before the tier was reached, with the reported achievements joined.
 */
export function serverUnlockGold(id: string, tier: number, reply: JoinedRewards | null | undefined): number {
  const a = ACH_TIERS.find(x => x.id === id);
  if (!a || tier <= (reply?.claimed?.[id] ?? 0)) return 0;
  const paid = (reply?.tiers[id] ?? 0) >= tier || !(achReported(id) || serverMeasured(id))
    || (!!reply?.counts && ONE_MORE.includes(id) && (reply.counts[id] ?? 0) + 1 >= a.thresholds[tier - 1]!);
  return paid ? achTierGold(a, tier, reply?.kept?.[id]) : 0;
}
