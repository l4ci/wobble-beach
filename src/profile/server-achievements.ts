import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import type { ProfileStats } from '../config/types';
import { ACH_TIERS, achReported, achTierGold } from '../data/achievement-tiers';

/**
 * The achievements of a profile whose gold the server pays, as the server sees them (#2937). It measures seven of them without
 * the game's numbers, so their progress on this device can be ahead: what is unlocked stays unlocked, only the gold follows the server.
 */

const NO_OWNED = { wardrobe: 0, sets: 0 };   // none of the seven reads the inventory

/** How each achievement the server measures is written into the statistics its value reads. */
const MEASURED: Readonly<Record<string, (n: number, st: ProfileStats) => Partial<ProfileStats>>> = {
  rally: n => ({ longestRally: n }), comebacks: n => ({ comebacks: n }), clean: n => ({ cleanWins: n }), tours: n => ({ tournamentWins: n }), goldearned: n => ({ goldEarned: n }),
  invites: n => ({ linkJoins: Array.from({ length: Math.min(n, 100) }, (_, i) => String(i)) }), rematch: (n, st) => ({ secret: { ...st.secret, rematch: n } }),
};
/** Whether the server measures achievement `id` itself, whatever this device counted. */
export const serverMeasured = (id: string): boolean => Object.hasOwn(MEASURED, id);

/** The reply with the reported achievements joined into the two tier maps: every reader needs one tier per achievement. */
export const joinReported = (reply: AchievementRewardTiers): AchievementRewardTiers =>
  ({ ...reply, tiers: { ...reply.tiers, ...reply.reported }, payableTiers: { ...reply.payableTiers, ...reply.reported } });

/** `st` raised to the server's values and the account's claims, for display; `st` itself without a reply. Never lowered, never stored. */
export function asServerCounts(st: ProfileStats, reply: Pick<AchievementRewardTiers, 'counts' | 'claimed'> | null | undefined): ProfileStats {
  if (!reply) return st;
  const out = { ...st, achClaims: { ...st.achClaims } };
  for (const [id, n] of Object.entries(reply.counts ?? {})) {
    if (n > (ACH_TIERS.find(a => a.id === id)?.val(st, NO_OWNED) ?? n)) Object.assign(out, MEASURED[id]?.(n, out));
  }
  for (const [id, tier] of Object.entries(reply.claimed ?? {})) out.achClaims[id] = Math.max(out.achClaims[id] ?? 0, tier);
  return out;
}

/** Counted one by one: the match or tournament that just ended is not in the reply yet, but the server counts it too. */
const ONE_MORE: readonly string[] = ['comebacks', 'clean', 'tours'];

/**
 * The gold the server pays for a tier this device just reached, for the unlock notice; 0 when it pays none or is not known to.
 * `reply`: read before the tier was reached, with the reported achievements joined.
 */
export function serverUnlockGold(id: string, tier: number, reply: AchievementRewardTiers | null | undefined): number {
  const a = ACH_TIERS.find(x => x.id === id);
  if (!a || tier <= (reply?.claimed?.[id] ?? 0)) return 0;
  const gold = achTierGold(a, tier);
  if (achReported(id)) return (reply?.tiers[id] ?? 0) >= tier ? gold : 0;
  if (!serverMeasured(id)) return gold;
  if (!reply?.counts) return 0;
  // A rally is a best value: the match that set it here sets it on the server as well.
  const paid = id === 'rally' || (reply.tiers[id] ?? 0) >= tier || (ONE_MORE.includes(id) && (reply.counts[id] ?? 0) + 1 >= a.thresholds[tier - 1]!);
  return paid ? gold : 0;
}
