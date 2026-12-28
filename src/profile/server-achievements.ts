import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import type { ProfileStats } from '../config/types';
import { ACH_TIERS, achReported, achTierGold, goldOfItself } from '../data/achievement-tiers';

/**
 * The achievements of a profile whose gold the server pays, as the server sees them (#2937). It measures seven of them without
 * the game's numbers, so their progress on this device can be ahead: what is unlocked stays unlocked, only the gold follows the server.
 */

const NO_OWNED = { wardrobe: 0, sets: 0 };   // none of the seven reads the inventory

/** How each achievement the server measures is written into the statistics its value reads. */
const MEASURED: Readonly<Record<string, (n: number, st: ProfileStats) => Partial<ProfileStats>>> = {
  rally: n => ({ longestRally: n }), comebacks: n => ({ comebacks: n }), clean: n => ({ cleanWins: n }), tours: n => ({ tournamentWins: n }), goldearned: (n, st) => ({ goldEarned: n + goldOfItself(st) }),
  invites: n => ({ linkJoins: Array.from({ length: Math.min(n, 100) }, (_, i) => String(i)) }), rematch: (n, st) => ({ secret: { ...st.secret, rematch: n } }),
};
/** Whether the server measures achievement `id` itself, whatever this device counted. */
export const serverMeasured = (id: string): boolean => Object.hasOwn(MEASURED, id);

/** `kept`: the tier up to which each reported achievement pays its amount of before #2937, frozen for the profile at the cutover. */
export type JoinedRewards = AchievementRewardTiers & { kept?: Record<string, number> };
/** The reply with the reported achievements joined into the two tier maps, which carried their kept tiers: every reader needs one tier per achievement. */
export function joinReported(reply: AchievementRewardTiers): JoinedRewards {
  const kept = Object.entries(reply.tiers).filter(([id, tier]) => achReported(id) && tier > 0);
  return {
    ...reply, tiers: { ...reply.tiers, ...reply.reported }, payableTiers: { ...reply.payableTiers, ...reply.reported },
    ...(kept.length ? { kept: Object.fromEntries(kept) } : {}),
  };
}

/** `st` raised to the server's values and the account's claims, for display; `st` itself without a reply. Never lowered, never stored. */
export function asServerCounts(st: ProfileStats, reply: Pick<AchievementRewardTiers, 'counts' | 'claimed'> | null | undefined): ProfileStats {
  if (!reply) return st;
  const out = { ...st, achClaims: { ...st.achClaims } };
  for (const [id, tier] of Object.entries(reply.claimed ?? {})) out.achClaims[id] = Math.max(out.achClaims[id] ?? 0, tier);
  for (const [id, n] of Object.entries(reply.counts ?? {})) {
    if (n > (ACH_TIERS.find(a => a.id === id)?.val(st, NO_OWNED) ?? n)) Object.assign(out, MEASURED[id]?.(n, out));
  }
  return out;
}

/** Counted one by one: the match or tournament that just ended is not in the reply yet, but the server counts it too. */
const ONE_MORE: readonly string[] = ['comebacks', 'clean', 'tours'];

/**
 * The gold the server pays for a tier this device just reached, for the unlock notice; 0 when it pays none or is not known to.
 * `reply`: read before the tier was reached, with the reported achievements joined.
 */
export function serverUnlockGold(id: string, tier: number, reply: JoinedRewards | null | undefined): number {
  const a = ACH_TIERS.find(x => x.id === id);
  if (!a || tier <= (reply?.claimed?.[id] ?? 0)) return 0;
  const gold = achTierGold(a, tier, reply?.kept?.[id]);
  if (achReported(id)) return (reply?.tiers[id] ?? 0) >= tier ? gold : 0;
  if (!serverMeasured(id)) return gold;
  if (!reply?.counts) return 0;
  const paid = (reply.tiers[id] ?? 0) >= tier || (ONE_MORE.includes(id) && (reply.counts[id] ?? 0) + 1 >= a.thresholds[tier - 1]!);
  return paid ? gold : 0;
}
