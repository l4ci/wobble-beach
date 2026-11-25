import type { AccountCollection } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import { quote, seasonsAt } from './catalogue';
import type { LedgerBalance, LedgerEntry, LedgerPost, MemoryCutoverBook } from './ledger';
import { holdsProfile } from './match-store';

/**
 * Shop purchases on the server (#1341 slice 2, #1344): a command (profile, item, quote version, request id) priced from the
 * sale catalogue and booked in the shadow ledger as a `purchase` entry of minus the price. Shadow: nothing reads it yet and
 * the client stays authoritative; ownership is what the server sold (the client's earlier inventory arrives with the cutover).
 */
export interface PurchaseInput { profileId: string; itemId: string; quoteVersion: number; requestId: string; at: number }
export interface Purchase { requestId: string; profileId: string; itemId: string; price: number; bookedAt: number }
export type PurchaseResult =
  | { kind: 'ok'; purchase: Purchase }
  | { kind: 'stale'; version: number }
  | { kind: 'short'; missing: number }
  | { kind: 'not-for-sale' | 'unknown-profile' | 'out-of-season' | 'owned' | 'request-reused' };

export interface ShopStore {
  /** Books the purchase once per (account, request id); every refusal books nothing. */
  purchase(proof: AccountProof, device: string, input: PurchaseInput): Promise<PurchaseResult>;
}

/**
 * What a purchase decision reads, all under the account's lock: the entry booked under the request id, if any (`taken` when
 * another command, an achievement claim, booked it: one request index per account), and the profile's state.
 */
export interface PurchaseState {
  prior: Purchase | 'taken' | null;
  holdsProfile: boolean;
  /** Whether the profile already bought the item. */
  owned: boolean;
  balance: LedgerBalance | null;
}

/**
 * The decision, in this order: a repeat of a booked request id answers the booking (or `request-reused` for another profile or
 * item); then the profile, the quote version, the item, ownership (never charged twice, whatever the version), the season by
 * server date, the gold. Shared by both stores so they cannot disagree.
 */
export function decide(input: PurchaseInput, state: PurchaseState): PurchaseResult {
  if (state.prior === 'taken') return { kind: 'request-reused' };
  if (state.prior) return state.prior.profileId === input.profileId && state.prior.itemId === input.itemId ? { kind: 'ok', purchase: state.prior } : { kind: 'request-reused' };
  if (!state.holdsProfile) return { kind: 'unknown-profile' };
  const q = quote(input.itemId, input.quoteVersion);
  if (q.kind !== 'ok') return q;
  if (state.owned) return { kind: 'owned' };
  if (q.season && !seasonsAt(input.at).includes(q.season)) return { kind: 'out-of-season' };
  const gold = state.balance?.gold ?? 0;
  if (gold < q.price) return { kind: 'short', missing: q.price - gold };
  return { kind: 'ok', purchase: { requestId: input.requestId, profileId: input.profileId, itemId: input.itemId, price: q.price, bookedAt: input.at } };
}

/** The ledger entry of a purchase: minus its price, no XP, under the server's economy version. */
export const purchaseEntry = (accountId: string, p: Purchase, economyVersion: number): LedgerEntry =>
  ({ ticketId: null, requestId: p.requestId, itemId: p.itemId, accountId, profileId: p.profileId, source: 'purchase', gold: -p.price, xp: 0, economyVersion, bookedAt: p.bookedAt });

/** The purchase an entry booked. */
export const purchaseOf = (e: LedgerEntry): Purchase => ({ requestId: e.requestId!, profileId: e.profileId, itemId: e.itemId!, price: -e.gold, bookedAt: e.bookedAt });

/** In-memory twin of `pgShopStore`: one synchronous step over the ledger, so two purchases cannot interleave. An item of the profile's opening in the open epoch counts as owned. */
export function memoryShopStore(
  authorize: (proof: AccountProof, device: string) => void,
  wait: () => Promise<void> | undefined,
  collectionOf: (accountId: string) => AccountCollection | undefined,
  ledger: { post: LedgerPost; cutover: Pick<MemoryCutoverBook, 'opening'> },
  economyVersion: number,
): ShopStore {
  return {
    async purchase(proof, device, input) {
      const pending = wait();
      if (pending) await pending;
      authorize(proof, device);
      const me = proof.accountId;
      return ledger.post(me, input.profileId, (entries, balance) => {
        const prior = entries.find(e => e.requestId === input.requestId);
        // Bought on the server, or held by the profile's opening (#1530): either way it is owned.
        const owned = entries.some(e => e.source === 'purchase' && e.profileId === input.profileId && e.itemId === input.itemId)
          || (ledger.cutover.opening(me, input.profileId)?.owned.includes(input.itemId) ?? false);
        const result = decide(input, { prior: prior ? (prior.source === 'purchase' ? purchaseOf(prior) : 'taken') : null, holdsProfile: holdsProfile(collectionOf(me), input.profileId), owned, balance });
        if (result.kind !== 'ok' || prior) return { result };
        return { result, entries: [purchaseEntry(me, result.purchase, economyVersion)], balance: { ...balance!, gold: balance!.gold - result.purchase.price } };
      });
    },
  };
}
