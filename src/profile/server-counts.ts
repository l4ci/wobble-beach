import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import type { ProfileStats } from '../config/types';
import { ACH_TIERS } from '../data/achievement-tiers';

/**
 * What the achievements screen shows of the server's own counts (#2937). A module of its own, so it loads with that screen and
 * not at the first paint.
 */

const NO_OWNED = { wardrobe: 0, sets: 0 };   // none of those the server measures reads the inventory

/** How each achievement the server measures is written into the statistics its value reads. */
const MEASURED: Readonly<Record<string, (n: number, st: ProfileStats) => Partial<ProfileStats>>> = {
  rally: n => ({ longestRally: n }), comebacks: n => ({ comebacks: n }), clean: n => ({ cleanWins: n }), tours: n => ({ tournamentWins: n }), goldearned: (n, st) => ({ goldEarned: n + (st.achOwnGold ?? 0) }),
  invites: n => ({ linkJoins: Array.from({ length: Math.min(n, 100) }, (_, i) => String(i)) }), rematch: (n, st) => ({ secret: { ...st.secret, rematch: n } }), runwins: (n, st) => ({ secret: { ...st.secret, runwins: n } }),
};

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
