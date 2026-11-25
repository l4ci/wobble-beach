import type { AccountCollection } from '@wobble/shared';
import { ACH_TIERS, achTier, achTierGold, decodeProfiles, decodeStats, ownedCounts } from '@wobble/shared/match';
import type { AccountProof } from './account-save-store';
import { EMPTY_BALANCE, type LedgerEntry, type LedgerPost } from './ledger';
import { holdsProfile } from './match-store';

/**
 * Achievement claims on the server (#1409): a command (profile, achievement, tier, request id) that books the tier's gold from
 * the shared tier table (`ACH_TIERS`, `achTierGold`) as one `achievement` ledger entry, once per (profile, achievement, tier),
 * when the profile's stored documents reach the tier. Shadow: nothing reads it yet and the client stays authoritative.
 * The server trusts the uploaded statistics here; whether it should at the cutover is the open question of #1409.
 */
export interface ClaimInput { profileId: string; id: string; tier: number; requestId: string; at: number }
export interface Claim { requestId: string; profileId: string; id: string; tier: number; gold: number; bookedAt: number }
export type ClaimResult =
  | { kind: 'ok'; claim: Claim }
  | { kind: 'unknown-profile' | 'unknown-tier' | 'unpaid' | 'unreached' | 'claimed' | 'request-reused' };

export interface AchievementClaimStore {
  /** Books the tier once per (account, request id) and once per (profile, achievement, tier); every refusal books nothing. */
  claim(proof: AccountProof, device: string, input: ClaimInput): Promise<ClaimResult>;
}

/** The ledger key of a tier: the unique key (receipt, account, profile, source) pays it once. */
export const claimReceipt = (id: string, tier: number): string => `achievement:${id}:${tier}`;

/**
 * The tier of achievement `id` that `profileId` reached by the account's stored documents: the statistics of `stats:<id>` and,
 * for an inventory achievement, the inventory of `profile:<id>`. A missing document reads as a fresh profile; 0 for an unknown id.
 */
export function reachedTier(collection: AccountCollection | undefined, profileId: string, id: string): number {
  const a = ACH_TIERS.find(x => x.id === id);
  if (!a) return 0;
  const body = (key: string): unknown => collection?.find(d => d.key === key)?.body ?? null;
  const statsBody = body(`stats:${profileId}`), profileBody = body(`profile:${profileId}`);
  const stats = decodeStats(statsBody === null ? null : JSON.stringify(statsBody));
  const profile = a.fromInventory && profileBody !== null ? decodeProfiles(JSON.stringify([profileBody]), null, () => profileId).profiles[0] : undefined;
  return achTier(a, stats, ownedCounts(profile?.inventory ?? []));
}

/** What a claim decision reads, all under the account's lock. */
export interface ClaimState {
  /** The claim booked under the request id, if any; `taken` when another command (a purchase) booked it. */
  prior: Claim | 'taken' | null;
  holdsProfile: boolean;
  /** Whether the profile booked this tier before (under any request id). */
  booked: boolean;
  /** Reads the reached tier from the stored documents; called only when the decision gets that far. */
  reached: () => number;
}

/**
 * The decision, in this order: a repeat of a booked request id answers the booking (or `request-reused` for another profile,
 * achievement or tier, or a request id a purchase booked); then the profile, the achievement and tier, the gold (an unpaid
 * achievement books nothing), a tier booked before, the stored documents. Shared by both stores so they cannot disagree.
 */
export function decideClaim(input: ClaimInput, state: ClaimState): ClaimResult {
  const { prior } = state;
  if (prior === 'taken') return { kind: 'request-reused' };
  if (prior) return prior.profileId === input.profileId && prior.id === input.id && prior.tier === input.tier ? { kind: 'ok', claim: prior } : { kind: 'request-reused' };
  if (!state.holdsProfile) return { kind: 'unknown-profile' };
  const a = ACH_TIERS.find(x => x.id === input.id);
  if (!a || !Number.isInteger(input.tier) || input.tier < 1 || input.tier > a.thresholds.length) return { kind: 'unknown-tier' };
  const gold = achTierGold(a, input.tier);
  if (gold <= 0) return { kind: 'unpaid' };
  if (state.booked) return { kind: 'claimed' };
  if (state.reached() < input.tier) return { kind: 'unreached' };
  return { kind: 'ok', claim: { requestId: input.requestId, profileId: input.profileId, id: input.id, tier: input.tier, gold, bookedAt: input.at } };
}

/** The ledger entry of a claim: the tier's gold, no XP, under the server's economy version. */
export const claimEntry = (accountId: string, c: Claim, economyVersion: number): LedgerEntry =>
  ({ ticketId: claimReceipt(c.id, c.tier), requestId: c.requestId, accountId, profileId: c.profileId, source: 'achievement', gold: c.gold, xp: 0, economyVersion, bookedAt: c.bookedAt });

/** The claim an `achievement` entry booked; null for a receipt of another shape. */
export function claimOf(e: Pick<LedgerEntry, 'ticketId' | 'requestId' | 'profileId' | 'gold' | 'bookedAt'>): Claim | null {
  const m = /^achievement:([a-z0-9]+):(\d+)$/.exec(e.ticketId ?? '');
  return m && e.requestId ? { requestId: e.requestId, profileId: e.profileId, id: m[1]!, tier: Number(m[2]), gold: e.gold, bookedAt: e.bookedAt } : null;
}

/** In-memory twin of `pgAchievementClaimStore`: one synchronous step over the ledger, so two claims cannot interleave. */
export function memoryAchievementClaimStore(
  authorize: (proof: AccountProof, device: string) => void,
  wait: () => Promise<void> | undefined,
  collectionOf: (accountId: string) => AccountCollection | undefined,
  ledger: { post: LedgerPost },
  economyVersion: number,
): AchievementClaimStore {
  return {
    async claim(proof, device, input) {
      const pending = wait();
      if (pending) await pending;
      authorize(proof, device);
      const me = proof.accountId, collection = collectionOf(me), receipt = claimReceipt(input.id, input.tier);
      return ledger.post(me, input.profileId, (entries, balance) => {
        const mine = entries.filter(e => e.source === 'achievement');
        const priorEntry = entries.find(e => e.requestId === input.requestId);
        const result = decideClaim(input, {
          prior: priorEntry ? (priorEntry.source === 'achievement' && claimOf(priorEntry)) || 'taken' : null,
          holdsProfile: holdsProfile(collection, input.profileId),
          booked: mine.some(e => e.profileId === input.profileId && e.ticketId === receipt),
          reached: () => reachedTier(collection, input.profileId, input.id),
        });
        if (result.kind !== 'ok' || priorEntry) return { result };
        const b = balance ?? EMPTY_BALANCE, gold = result.claim.gold;
        return { result, entries: [claimEntry(me, result.claim, economyVersion)], balance: { ...b, gold: b.gold + gold, goldEarned: b.goldEarned + gold } };
      });
    },
  };
}
