/** What an invite link offers (#1806): the inviter's leaderboard name (null when none) and the gold both players get. */
export interface ReferralOfferView { readonly name: string | null; readonly gold: number }

/**
 * The question asked before an invite link's code is stored (#1806). `offer` is null when there is nothing to ask. Only
 * `accept()` stores the code; `decline()` drops it. Both clear the offer, and the listeners hear every change.
 */
export interface ReferralOfferUi {
  readonly offer: ReferralOfferView | null;
  accept(): void;
  decline(): void;
  subscribe(listener: () => void): () => void;
}
