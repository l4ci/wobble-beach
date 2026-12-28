import type pg from 'pg';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { claimEntry, claimOf, claimedTiers, decideClaim, type AchievementClaimStore } from './achievement-claims';
import { holdsProfile, withAccountTransaction } from './pg-account-transaction';
import { priorUnder } from './ledger';
import { lockBalances, pgPostEntries, priorEntryIn } from './pg-ledger';
import { accountClaimsIn, freezeBaseline, profileFacts, purchased, readProgress } from './pg-achievement-progress';

/**
 * Claims on PostgreSQL (#1409), one transaction per request. Lock order, numbered as in `LOCK_ORDER` of pg-locks
 * (accounts, ticket, ending counts, ratings, balance step 6, quest state step 8): (1) the own account row,
 * `FOR NO KEY UPDATE` (`withAccountTransaction`; it serialises every claim of the account, over all its profiles and devices, so
 * the reads of the request id, the receipts and the gold of the reported achievements cannot race), no seats, no ticket, no ending counts, no ratings, (6) the profile's balance row, created if missing and locked
 * (`lockBalances`), which a concurrent ticket booking of the same profile also takes. No quest state. The progress row (#1481) is
 * read without a lock before step 6, as of the last committed write: a settlement only raises the counters a claim reads (a broken
 * streak lowers only the running streak, never the best one), and the one write that lowers them, the cutover's `freezeBaseline`,
 * runs once while claims are closed. The other facts (won tournaments, paid gold, invitations, rematches) only rise too. The ledger's unique key on the receipt and the request index of migration 025 are the last fences.
 */
export function pgAchievementClaimStore(pool: pg.Pool): AchievementClaimStore {
  return {
    progress: (accountId, profileId) => readProgress(pool, accountId, profileId),
    facts: (accountId, profileId) => profileFacts(pool, accountId, profileId),
    claimed: async accountId => claimedTiers(await accountClaimsIn(pool, accountId)),
    freezeBaseline: (accountId, profileId, baseline) => freezeBaseline(pool, accountId, profileId, baseline),
    claim(proof, device, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = proof.accountId;
        // Any source: a request id is unique per account across commands (025's index), so a purchase's id is taken.
        const prior = priorUnder(await priorEntryIn(client, me, input.requestId), 'achievement', claimOf);
        // Read before the decision whenever it may get that far: the decision itself is synchronous.
        const facts = prior ? null : { ...await profileFacts(client, me, input.profileId), purchased: await purchased(client, me, input.profileId) };
        const result = decideClaim(input, { prior, holdsProfile: !!prior || await holdsProfile(client, me, input.profileId), facts: () => facts! });
        if (result.kind !== 'ok' || prior) return result;
        await lockBalances(client, [[me, input.profileId]], input.at);
        const e = claimEntry(me, result.claim, ECONOMY_VERSION);
        await pgPostEntries(client, [e], input.at, 'throw');
        return result;
      });
    },
  };
}
