import type { ProfileStats } from '../config/types';
import { claimGoldBetween } from './achievements';
import { applyAward } from './economy';

/**
 * Reconcile a guest stats merge before its single write-ahead save. The field policies
 * already capped losing claims; pay only the tiers absent from the winning document.
 * A reported achievement pays what the losing device was paid: the amounts of before #2937 up to `achLowFrom`, the lower ones above.
 * Account claim gold belongs to the server ledger and does not use this path.
 */
export function reconcileClaimGold(winner: ProfileStats, merged: ProfileStats): ProfileStats {
  const goldOf = (id: string, tier: number): number => claimGoldBetween(id, winner.achClaims?.[id] ?? 0, tier, merged.achLowFrom?.[id] ?? tier);
  const gold = Object.entries(merged.achClaims ?? {}).reduce((sum, [id, tier]) => sum + goldOf(id, tier), 0);
  const out = { ...merged }, own = goldOf('goldearned', merged.achClaims?.goldearned ?? 0);
  if (own > 0) out.achOwnGold = (out.achOwnGold ?? 0) + own;
  applyAward(out, { gold, xp: 0 });
  return out;
}
