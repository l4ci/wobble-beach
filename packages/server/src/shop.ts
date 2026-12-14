import { gateLevelOf, levelFor, setGateLevel } from '@wobble/shared/match';
import type { MemoryAccountGuard } from './memory-account-guard';
import type { AccountCollection } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import { catalogueItem, quote, quoteSet, seasonsAt, setOfItem, setParts, splitSetPrice } from './catalogue';
import { postEntries, priorUnder, type LedgerBalance, type LedgerEntry, type LedgerPost, type MemoryCutoverBook } from './ledger';
import { holdsProfile } from './account-save-view';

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
  | { kind: 'level'; level: number }
  | { kind: 'not-for-sale' | 'unknown-profile' | 'out-of-season' | 'owned' | 'request-reused' };

export interface SetPurchaseInput { profileId: string; setId: string; quoteVersion: number; requestId: string; at: number }
/** A booked set purchase: the parts it added, in set order, and the set price it charged. */
export interface SetPurchase { requestId: string; profileId: string; setId: string; items: string[]; price: number; bookedAt: number }
export type SetPurchaseResult = Exclude<PurchaseResult, { kind: 'ok' }> | { kind: 'ok'; purchase: SetPurchase };

export interface ShopStore {
  /** Books the purchase once per (account, request id); every refusal books nothing. */
  purchase(proof: AccountProof, device: string, input: PurchaseInput): Promise<PurchaseResult>;
  /** Books a set purchase once per (account, request id): every missing part in one step; every refusal books nothing. */
  purchaseSet(proof: AccountProof, device: string, input: SetPurchaseInput): Promise<SetPurchaseResult>;
}

/**
 * What a purchase decision reads, all under the account's lock: the entry booked under the request id, if any (`taken` when
 * another command booked it: an achievement claim, or a set of two or more parts, which also wrote `setPartKey` rows; one
 * request index per account), and the profile's state.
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
 * server date, the rarity level, the gold. Shared by both stores so they cannot disagree.
 */
export function decide(input: PurchaseInput, state: PurchaseState): PurchaseResult {
  if (state.prior === 'taken') return { kind: 'request-reused' };
  if (state.prior) return state.prior.profileId === input.profileId && state.prior.itemId === input.itemId ? { kind: 'ok', purchase: state.prior } : { kind: 'request-reused' };
  if (!state.holdsProfile) return { kind: 'unknown-profile' };
  const q = quote(input.itemId, input.quoteVersion);
  if (q.kind !== 'ok') return q;
  if (state.owned) return { kind: 'owned' };
  if (q.season && !seasonsAt(input.at).includes(q.season)) return { kind: 'out-of-season' };
  const gate = gateLevelOf(input.itemId);
  if (gate !== null && levelFor(state.balance?.xp ?? 0) < gate) return { kind: 'level', level: gate };
  const gold = state.balance?.gold ?? 0;
  if (gold < q.price) return { kind: 'short', missing: q.price - gold };
  return { kind: 'ok', purchase: { requestId: input.requestId, profileId: input.profileId, itemId: input.itemId, price: q.price, bookedAt: input.at } };
}

/** The ledger entry of a purchase: minus its price, no XP, under the server's economy version. */
export const purchaseEntry = (accountId: string, p: Purchase, economyVersion: number): LedgerEntry =>
  ({ ticketId: null, requestId: p.requestId, itemId: p.itemId, accountId, profileId: p.profileId, source: 'purchase', gold: -p.price, xp: 0, economyVersion, bookedAt: p.bookedAt });

/** The purchase an entry booked. */
export const purchaseOf = (e: LedgerEntry): Purchase => ({ requestId: e.requestId!, profileId: e.profileId, itemId: e.itemId!, price: -e.gold, bookedAt: e.bookedAt });

/**
 * The ledger key of a set's further parts (#1511). A set booking writes one `purchase` entry per missing part: the first under
 * the client's request id, so the account's one request index still reserves it, every other under `<requestId>/<itemId>`.
 * A client request id never holds `/` (`REQUEST_ID` in the wire contract), so no client id names a derived key and
 * (account, request id) stays unique without a migration.
 */
export const setPartKey = (requestId: string, itemId: string): string => `${requestId}/${itemId}`;
export const isSetPartKey = (requestId: string, key: string): boolean => key.startsWith(`${requestId}/`);

/** What a set purchase decision reads, under the account's lock, like `PurchaseState`. */
export interface SetPurchaseState {
  /** The set booked under the request id, `taken` when the id booked anything else, null when it booked nothing. */
  prior: SetPurchase | 'taken' | null;
  holdsProfile: boolean;
  /** Every item the profile already bought. */
  owned: readonly string[];
  balance: LedgerBalance | null;
}

/**
 * The set decision, in the item purchase's order: a repeat answers the booking (or `request-reused` for another profile or
 * set); then the profile, the quote version, the set, a set with nothing left to add (`owned`), the season of every part by
 * server date, the rarity level, the gold. The price is `quoteSet`'s: the client's set rule over the missing parts.
 */
export function decideSet(input: SetPurchaseInput, state: SetPurchaseState): SetPurchaseResult {
  if (state.prior === 'taken') return { kind: 'request-reused' };
  if (state.prior) {
    const p = state.prior;
    if (p.profileId !== input.profileId || p.setId !== input.setId) return { kind: 'request-reused' };
    // One row and no `setPartKey` rows: a one-part set booking or an item purchase of a part. A one-part set booking left every
    // other part owned, so a missing one marks an item purchase. With every part owned, nothing tells them apart (#1511).
    const other = setParts(p.setId).filter(id => id !== p.items[0]);
    if (p.items.length === 1 && other.some(id => !state.owned.includes(id))) return { kind: 'request-reused' };
    return { kind: 'ok', purchase: p };
  }
  if (!state.holdsProfile) return { kind: 'unknown-profile' };
  const q = quoteSet(input.setId, state.owned, input.quoteVersion);
  if (q.kind !== 'ok') return q;
  if (q.missing.length === 0) return { kind: 'owned' };
  const onSale = seasonsAt(input.at);
  if (q.seasons.some(s => !onSale.includes(s))) return { kind: 'out-of-season' };
  const gate = setGateLevel({ items: setParts(input.setId) });
  if (gate !== null && levelFor(state.balance?.xp ?? 0) < gate) return { kind: 'level', level: gate };
  const gold = state.balance?.gold ?? 0;
  if (gold < q.price) return { kind: 'short', missing: q.price - gold };
  return { kind: 'ok', purchase: { requestId: input.requestId, profileId: input.profileId, setId: input.setId, items: q.missing, price: q.price, bookedAt: input.at } };
}

/** The ledger entries of a set purchase: one `purchase` per part, the set price split over them (`splitSetPrice`). */
export function setPurchaseEntries(accountId: string, p: SetPurchase, economyVersion: number): LedgerEntry[] {
  const shares = splitSetPrice(p.items.map(id => catalogueItem(id)!.price), p.price);
  return p.items.map((itemId, i) => ({
    ticketId: null, requestId: i === 0 ? p.requestId : setPartKey(p.requestId, itemId), itemId, accountId, profileId: p.profileId,
    source: 'purchase', gold: -shares[i]!, xp: 0, economyVersion, bookedAt: p.bookedAt,
  }));
}

/**
 * The set purchase that `booked` records: the entry under the request id first, then its further parts in booking order.
 * Null when that entry is no purchase of a set's part (an achievement claim, an item of no set): `priorUnder` reads that as `taken`.
 */
export function setPurchaseOf(booked: readonly Pick<LedgerEntry, 'source' | 'requestId' | 'itemId' | 'profileId' | 'gold' | 'bookedAt'>[]): SetPurchase | null {
  const [first] = booked;
  const setId = first?.source === 'purchase' && first.itemId ? setOfItem(first.itemId) : null;
  if (!first || !setId) return null;
  return { requestId: first.requestId!, profileId: first.profileId, setId, items: booked.map(e => e.itemId!), price: -booked.reduce((n, e) => n + e.gold, 0), bookedAt: first.bookedAt };
}

/** In-memory twin of `pgShopStore`: one synchronous step over the ledger, so two purchases cannot interleave. An item of the profile's opening in the open epoch counts as owned. */
export function memoryShopStore(
  guard: MemoryAccountGuard,
  collectionOf: (accountId: string) => AccountCollection | undefined,
  ledger: { post: LedgerPost; cutover: Pick<MemoryCutoverBook, 'opening'> },
  economyVersion: number,
): ShopStore {
  return {
    async purchase(proof, device, input) {
      return guard(proof, device, () => {
        const me = proof.accountId;
        return ledger.post(me, input.profileId, (entries, balance) => {
          const anchor = entries.find(e => e.requestId === input.requestId) ?? null;
          // A set of two or more parts also wrote `setPartKey` rows under the id: the id booked a set, not this item.
          const setRows = entries.some(e => e.requestId !== undefined && isSetPartKey(input.requestId, e.requestId));
          // Bought on the server, or held by the profile's opening (#1530): either way it is owned.
          const owned = entries.some(e => e.source === 'purchase' && e.profileId === input.profileId && e.itemId === input.itemId)
            || (ledger.cutover.opening(me, input.profileId)?.owned.includes(input.itemId) ?? false);
          const prior = priorUnder(anchor, 'purchase', e => (setRows ? null : purchaseOf(e)));
          const result = decide(input, { prior, holdsProfile: holdsProfile(collectionOf(me), input.profileId), owned, balance });
          if (result.kind !== 'ok' || prior) return { result };
          return postEntries(result, entries, balance, [purchaseEntry(me, result.purchase, economyVersion)]);
        });
      });
    },
    async purchaseSet(proof, device, input) {
      return guard(proof, device, () => {
        const me = proof.accountId;
        return ledger.post(me, input.profileId, (entries, balance) => {
          const anchor = entries.find(e => e.requestId === input.requestId) ?? null;
          const prior = priorUnder(anchor, 'purchase', a => setPurchaseOf([a, ...entries.filter(e => e.requestId !== undefined && isSetPartKey(input.requestId, e.requestId))]));
          // Bought on the server, or held by the profile's opening (#1530).
          const owned = [...entries.flatMap(e => e.source === 'purchase' && e.profileId === input.profileId && e.itemId ? [e.itemId] : []),
            ...(ledger.cutover.opening(me, input.profileId)?.owned ?? [])];
          const result = decideSet(input, { prior, holdsProfile: holdsProfile(collectionOf(me), input.profileId), owned, balance });
          if (result.kind !== 'ok' || prior) return { result };
          return postEntries(result, entries, balance, setPurchaseEntries(me, result.purchase, economyVersion));
        });
      });
    },
  };
}
