import type { AccountCollection } from '@wobble/shared';
import { ACH_TIERS, achTierGold } from '@wobble/shared/match';
import type { AccountProof } from './account-save-store';
import { EMPTY_BALANCE, type LedgerEntry, type LedgerPost } from './ledger';
import { holdsProfile } from './match-store';
import { baselineClaimed, reachedTier, type AchievementBaseline, type ProgressRow } from './achievement-progress';

/**
 * Achievement claims on the server (#1409): a command (profile, achievement, tier, request id) that books the tier's gold from
 * the shared tier table (`ACH_TIERS`, `achTierGold`) as one `achievement` ledger entry, once per (profile, achievement, tier),
 * when the server's own facts reach the tier (#1481, option A): the baseline frozen at the cutover plus the counters of verified
 * tickets settled since, and for wardrobe and sets the baseline inventory plus booked purchases (`achievement-progress.ts`).
 * The statistics the client uploads are never read. Shadow: nothing reads it yet and the client stays authoritative.
 */
export interface ClaimInput { profileId: string; id: string; tier: number; requestId: string; at: number }
export interface Claim { requestId: string; profileId: string; id: string; tier: number; gold: number; bookedAt: number }
export type ClaimResult =
  | { kind: 'ok'; claim: Claim }
  | { kind: 'unknown-profile' | 'unknown-tier' | 'unpaid' | 'unreached' | 'claimed' | 'request-reused' };

export interface AchievementClaimStore {
  /** Books the tier once per (account, request id) and once per (profile, achievement, tier); every refusal books nothing. */
  claim(proof: AccountProof, device: string, input: ClaimInput): Promise<ClaimResult>;
  /** The profile's baseline and server counters (#1481); both null before anything was counted or frozen. */
  progress(accountId: string, profileId: string): Promise<ProgressRow>;
  /**
   * The cutover's step (#1347) for one profile: stores `baseline` once and resets the counters, which from then on count on top
   * of it (the uploaded statistics already hold every match before the cutover). False when a baseline exists: it never moves.
   */
  freezeBaseline(accountId: string, profileId: string, baseline: AchievementBaseline): Promise<boolean>;
}

/** The ledger key of a tier: the unique key (receipt, account, profile, source) pays it once. */
export const claimReceipt = (id: string, tier: number): string => `achievement:${id}:${tier}`;

/** The items the ledger booked as purchases of `profileId`, from the account's entries. */
export const purchasedItems = (entries: readonly Pick<LedgerEntry, 'source' | 'profileId' | 'itemId'>[], profileId: string): string[] =>
  entries.flatMap(e => (e.source === 'purchase' && e.profileId === profileId && e.itemId ? [e.itemId] : []));

/** What a claim decision reads, all under the account's lock. */
export interface ClaimState {
  /** The claim booked under the request id, if any; `taken` when another command (a purchase) booked it. */
  prior: Claim | 'taken' | null;
  holdsProfile: boolean;
  /** Whether the profile booked this tier before (under any request id). */
  booked: boolean;
  /** Reads the server's facts of the profile (`ProgressRow` and its booked purchases); called only when the decision gets that far. */
  facts: () => { row: ProgressRow; purchased: readonly string[] };
}

/**
 * The decision, in this order: a repeat of a booked request id answers the booking (or `request-reused` for another profile,
 * achievement or tier, or a request id a purchase booked); then the profile, the achievement and tier, the gold (an unpaid
 * achievement books nothing), a tier booked before or claimed before the cutover (its gold is in the opening balance), the
 * server's facts. Shared by both stores so they cannot disagree.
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
  const { row, purchased } = state.facts();
  if (baselineClaimed(row, input.id, input.tier)) return { kind: 'claimed' };
  if (reachedTier(row, purchased, input.id) < input.tier) return { kind: 'unreached' };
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

/** What the memory claim store reads and writes of the memory progress store (`memoryAchievementProgress`). */
export interface ProgressRows { read(accountId: string, profileId: string): ProgressRow; freeze(accountId: string, profileId: string, baseline: AchievementBaseline): boolean }

/** In-memory twin of `pgAchievementClaimStore`: one synchronous step over the ledger, so two claims cannot interleave. */
export function memoryAchievementClaimStore(
  authorize: (proof: AccountProof, device: string) => void,
  wait: () => Promise<void> | undefined,
  collectionOf: (accountId: string) => AccountCollection | undefined,
  ledger: { post: LedgerPost },
  economyVersion: number,
  progress: ProgressRows,
): AchievementClaimStore {
  return {
    async progress(accountId, profileId) { return progress.read(accountId, profileId); },
    async freezeBaseline(accountId, profileId, baseline) { return progress.freeze(accountId, profileId, baseline); },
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
          facts: () => ({ row: progress.read(me, input.profileId), purchased: purchasedItems(entries, input.profileId) }),
        });
        if (result.kind !== 'ok' || priorEntry) return { result };
        const b = balance ?? EMPTY_BALANCE, gold = result.claim.gold;
        return { result, entries: [claimEntry(me, result.claim, economyVersion)], balance: { ...b, gold: b.gold + gold, goldEarned: b.goldEarned + gold } };
      });
    },
  };
}
