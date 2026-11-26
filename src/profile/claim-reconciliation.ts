import type { ProfileStats } from '../config/types';
import { claimGoldBetween } from './achievements';
import { applyAward } from './economy';

/**
 * Reconcile a guest stats merge before its single write-ahead save. The field policies
 * already capped losing claims; pay only the tiers absent from the winning document.
 * Account claim gold belongs to the server ledger and does not use this path.
 */
export function reconcileClaimGold(winner: ProfileStats, merged: ProfileStats): ProfileStats {
  const gold = Object.entries(merged.achClaims ?? {}).reduce((sum, [id, tier]) =>
    sum + claimGoldBetween(id, winner.achClaims?.[id] ?? 0, tier), 0);
  const out = { ...merged };
  applyAward(out, { gold, xp: 0 });
  return out;
}
