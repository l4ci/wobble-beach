import type { BuyStatus } from '../profile/shop';

/**
 * What the one primary button in the shop and wardrobe footer does (#1237).
 * `buy` and `equip` are live; `equipped` and `blocked` (too dear, level, out of season) are disabled.
 */
export type FootAction = 'buy' | 'equip' | 'equipped' | 'blocked';

/** Pure: an owned item offers Equip, or the disabled Equipped when it is already worn; the rest follows the buy status. */
export function footAction(status: BuyStatus | null, equipped: boolean): FootAction {
  if (!status) return 'blocked';
  if (status.kind === 'owned') return equipped ? 'equipped' : 'equip';
  return status.kind === 'buyable' ? 'buy' : 'blocked';
}
