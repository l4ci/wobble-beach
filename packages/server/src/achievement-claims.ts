import type { MemoryAccountGuard } from './memory-account-guard';
import type { AccountCollection } from '@wobble/shared';
import { ACH_REPORTED_MAX, ACH_TIERS, achReported, achTierGold } from '@wobble/shared/match';
import type { AccountProof } from './account-save-store';
import { paidEntry, postEntries, priorUnder, type LedgerEntry, type LedgerPost } from './ledger';
import { holdsProfile } from './account-save-view';
import { reachedTier, type AchievementBaseline, type LookedUp, type ProgressRow } from './achievement-progress';

/**
 * Achievement claims on the server (#1409): a command (profile, achievement, tier, request id) that books the tier's gold from
 * the shared tier table (`ACH_TIERS`, `achTierGold`) as one `achievement` ledger entry, once per (account, achievement, tier)
 * (#2937), when the server's own facts reach the tier (#1481, option A; `achievement-progress.ts`). The statistics the client
 * uploads are never read. An achievement only the game can report (`achReported`) has no server facts: its claim is taken at its
 * word, and all of them together pay an account at most `ACH_REPORTED_MAX`.
 */
export interface ClaimInput { profileId: string; id: string; tier: number; requestId: string; at: number }
export interface Claim { requestId: string; profileId: string; id: string; tier: number; gold: number; bookedAt: number }
export type ClaimResult =
  | { kind: 'ok'; claim: Claim }
  | { kind: 'unknown-profile' | 'unknown-tier' | 'unpaid' | 'unreached' | 'claimed' | 'request-reused' };

export interface AchievementClaimStore {
  /** Books the tier once per (account, request id) and once per (account, achievement, tier); every refusal books nothing. */
  claim(proof: AccountProof, device: string, input: ClaimInput): Promise<ClaimResult>;
  /** What a claim of the profile is decided on, without its purchases: the reward view reads it (#2937). */
  facts(accountId: string, profileId: string): Promise<ProfileFacts>;
  /** The highest tier of each achievement any profile of the account claimed. */
  claimed(accountId: string): Promise<Record<string, number>>;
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

/** The achievement claims of one account, over all its profiles (#2937). */
export interface AccountClaims {
  /** The receipts the ledger booked. */
  receipts: ReadonlySet<string>;
  /** The highest tier a profile had claimed before the cutover, per achievement: its gold is in that profile's opening balance. */
  baseline: Readonly<Record<string, number>>;
  /** Gold the ledger booked for reported achievements, at whatever amount the tier paid then. */
  reportedGold: number;
}
const raise = (tiers: Record<string, number>, id: string, tier: number): void => { tiers[id] = Math.max(tiers[id] ?? 0, tier); };
export function accountClaims(booked: readonly Pick<LedgerEntry, 'ticketId' | 'gold'>[], baselines: readonly Readonly<Record<string, number>>[]): AccountClaims {
  const baseline: Record<string, number> = {};
  for (const claims of baselines) for (const [id, tier] of Object.entries(claims)) raise(baseline, id, tier);
  return {
    receipts: new Set(booked.flatMap(e => e.ticketId ?? [])), baseline,
    reportedGold: booked.reduce((n, e) => n + (achReported(receiptOf(e.ticketId)?.id ?? '') ? e.gold : 0), 0),
  };
}
/** The highest claimed tier per achievement, booked or from before the cutover. */
export function claimedTiers(c: AccountClaims): Record<string, number> {
  const tiers = { ...c.baseline };
  for (const receipt of c.receipts) { const r = receiptOf(receipt); if (r) raise(tiers, r.id, r.tier); }
  return tiers;
}
/** The highest tier of each reported achievement the account can still get gold for or has claimed, within `ACH_REPORTED_MAX`. */
export function reportedTiers(c: AccountClaims): Record<string, number> {
  const claimed = claimedTiers(c), left = ACH_REPORTED_MAX - c.reportedGold;
  return Object.fromEntries(ACH_TIERS.filter(a => achReported(a.id)).map(a => [a.id, achTierGold(a, 1) <= left ? a.thresholds.length : claimed[a.id] ?? 0]));
}

/** The server's facts of one profile, and the claims of its account. */
export interface ProfileFacts { row: ProgressRow; found: LookedUp; claims: AccountClaims }

/** What a claim decision reads, all under the account's lock. */
export interface ClaimState {
  /** The claim booked under the request id, if any; `taken` when another command (a purchase) booked it. */
  prior: Claim | 'taken' | null;
  holdsProfile: boolean;
  /** Reads the facts and the profile's booked purchases; called only when the decision gets that far. */
  facts: () => ProfileFacts & { purchased: readonly string[] };
}

/**
 * The decision, in this order: a repeat of a booked request id answers the booking (or `request-reused` for another profile,
 * achievement or tier, or a request id a purchase booked); then the profile, the achievement and tier, a tier any profile of the
 * account booked before or claimed before the cutover (its gold is in an opening balance), then the limit of the reported
 * achievements (`unpaid`) or, for every other one, the server's facts. Shared by both stores so they cannot disagree.
 */
export function decideClaim(input: ClaimInput, state: ClaimState): ClaimResult {
  const { prior } = state;
  if (prior === 'taken') return { kind: 'request-reused' };
  if (prior) return prior.profileId === input.profileId && prior.id === input.id && prior.tier === input.tier ? { kind: 'ok', claim: prior } : { kind: 'request-reused' };
  if (!state.holdsProfile) return { kind: 'unknown-profile' };
  const a = ACH_TIERS.find(x => x.id === input.id);
  if (!a || !Number.isInteger(input.tier) || input.tier < 1 || input.tier > a.thresholds.length) return { kind: 'unknown-tier' };
  const gold = achTierGold(a, input.tier);
  const { row, purchased, found, claims } = state.facts();
  if (claims.receipts.has(claimReceipt(input.id, input.tier)) || input.tier <= (claims.baseline[input.id] ?? 0)) return { kind: 'claimed' };
  if (achReported(input.id)) { if (claims.reportedGold + gold > ACH_REPORTED_MAX) return { kind: 'unpaid' }; }
  else if (reachedTier(row, purchased, input.id, found) < input.tier) return { kind: 'unreached' };
  return { kind: 'ok', claim: { requestId: input.requestId, profileId: input.profileId, id: input.id, tier: input.tier, gold, bookedAt: input.at } };
}

/** The ledger entry of a claim: the tier's gold, no XP, under the server's economy version. */
export const claimEntry = (accountId: string, c: Claim, economyVersion: number): LedgerEntry =>
  ({ ticketId: claimReceipt(c.id, c.tier), requestId: c.requestId, accountId, profileId: c.profileId, source: 'achievement', gold: c.gold, xp: 0, economyVersion, bookedAt: c.bookedAt });

/** The achievement and tier of a `claimReceipt`; null for another receipt. */
function receiptOf(receipt: string | null): { id: string; tier: number } | null {
  const m = /^achievement:([a-z0-9]+):(\d+)$/.exec(receipt ?? '');
  return m ? { id: m[1]!, tier: Number(m[2]) } : null;
}
/** The claim an `achievement` entry booked; null for a receipt of another shape. */
export function claimOf(e: Pick<LedgerEntry, 'ticketId' | 'requestId' | 'profileId' | 'gold' | 'bookedAt'>): Claim | null {
  const r = receiptOf(e.ticketId);
  return r && e.requestId ? { requestId: e.requestId, profileId: e.profileId, ...r, gold: e.gold, bookedAt: e.bookedAt } : null;
}

/** What the memory claim store reads and writes of the memory progress store (`memoryAchievementProgress`). */
export interface ProgressRows { baselineClaims(accountId: string): Record<string, number>[]; read(accountId: string, profileId: string): ProgressRow; freeze(accountId: string, profileId: string, baseline: AchievementBaseline): boolean }

/** In-memory twin of `pgAchievementClaimStore`: one synchronous step over the ledger, so two claims cannot interleave. */
export function memoryAchievementClaimStore(
  guard: MemoryAccountGuard,
  collectionOf: (accountId: string) => AccountCollection | undefined,
  ledger: { post: LedgerPost },
  economyVersion: number,
  progress: ProgressRows,
  lookUp: (accountId: string, profileId: string) => Omit<LookedUp, 'goldearned'>,
): AchievementClaimStore {
  const factsOf = (me: string, profileId: string, entries: readonly LedgerEntry[]): ProfileFacts => ({
    row: progress.read(me, profileId),
    found: { ...lookUp(me, profileId), goldearned: entries.reduce((n, e) => n + (e.profileId === profileId && paidEntry(e) ? Math.max(0, e.gold) : 0), 0) },
    claims: accountClaims(entries.filter(e => e.source === 'achievement'), progress.baselineClaims(me)),
  });
  const read = (me: string, profileId: string): ProfileFacts => ledger.post(me, profileId, entries => ({ result: factsOf(me, profileId, entries) }));
  return {
    async facts(accountId, profileId) { return read(accountId, profileId); },
    async claimed(accountId) { return claimedTiers(read(accountId, '').claims); },
    async progress(accountId, profileId) { return progress.read(accountId, profileId); },
    async freezeBaseline(accountId, profileId, baseline) { return progress.freeze(accountId, profileId, baseline); },
    async claim(proof, device, input) {
      return guard(proof, device, () => {
        const me = proof.accountId, collection = collectionOf(me);
        return ledger.post(me, input.profileId, (entries, balance) => {
          const priorEntry = entries.find(e => e.requestId === input.requestId) ?? null;
          const result = decideClaim(input, {
            prior: priorUnder(priorEntry, 'achievement', claimOf),
            holdsProfile: holdsProfile(collection, input.profileId),
            facts: () => ({ ...factsOf(me, input.profileId, entries), purchased: purchasedItems(entries, input.profileId) }),
          });
          if (result.kind !== 'ok' || priorEntry) return { result };
          return postEntries(result, entries, balance, [claimEntry(me, result.claim, economyVersion)]);
        });
      });
    },
  };
}
