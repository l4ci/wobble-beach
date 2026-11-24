import type pg from 'pg';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { claimEntry, claimOf, claimReceipt, decideClaim, reachedTier, type AchievementClaimStore } from './achievement-claims';
import { withAccountTransaction } from './pg-account-transaction';
import { holdsProfile } from './match-store';
import { lockBalances, storedDocs } from './pg-quest-ledger';

interface PriorRow { source: string; ticket_id: string | null; request_id: string; profile_id: string; gold: string; booked_at: string }

/**
 * Claims on PostgreSQL (#1409), one transaction per request. Lock order, numbered as after the M02 release (accounts, ticket,
 * ending counts, ratings, balance step 6, quest state step 7; before the release the balance is step 4): (1) the own account row,
 * `FOR NO KEY UPDATE` (`withAccountTransaction`; it serialises every claim of the account, so the request-id and receipt reads
 * cannot race), no seats, no ticket, no ending counts, no ratings, (6) the profile's balance row, created if missing and locked
 * (`lockBalances`), which a concurrent ticket booking of the same profile also takes. No quest state. The ledger's unique key on
 * the receipt and the request index of migration 025 are the last fences.
 */
export function pgAchievementClaimStore(pool: pg.Pool): AchievementClaimStore {
  return {
    claim(proof, device, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = proof.accountId, receipt = claimReceipt(input.id, input.tier);
        // Any source: a request id is unique per account across commands (025's index), so a purchase's id is taken.
        const priorRow = (await client.query<PriorRow>('SELECT source, ticket_id, request_id, profile_id, gold, booked_at FROM ledger_entries WHERE account_id=$1 AND request_id=$2', [me, input.requestId])).rows[0];
        const prior = !priorRow ? null : (priorRow.source === 'achievement'
          && claimOf({ ticketId: priorRow.ticket_id, requestId: priorRow.request_id, profileId: priorRow.profile_id, gold: Number(priorRow.gold), bookedAt: Number(priorRow.booked_at) })) || 'taken' as const;
        const docs = prior ? [] : await storedDocs(client, me, input.profileId);
        const booked = !prior && (await client.query("SELECT 1 FROM ledger_entries WHERE account_id=$1 AND profile_id=$2 AND ticket_id=$3 AND source='achievement'", [me, input.profileId, receipt])).rowCount !== 0;
        const result = decideClaim(input, { prior, holdsProfile: !!prior || holdsProfile(docs, input.profileId), booked, reached: () => reachedTier(docs, input.profileId, input.id) });
        if (result.kind !== 'ok' || prior) return result;
        await lockBalances(client, [[me, input.profileId]], input.at);
        const e = claimEntry(me, result.claim, ECONOMY_VERSION);
        await client.query(
          'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,NULL,$5,$6,$7,$8,$9)',
          [e.accountId, e.profileId, e.ticketId, e.requestId, e.source, e.gold, e.xp, e.economyVersion, e.bookedAt]);
        await client.query('UPDATE ledger_balances SET gold=gold+$3, gold_earned=gold_earned+$3, updated_at=$4 WHERE account_id=$1 AND profile_id=$2', [me, input.profileId, e.gold, input.at]);
        return result;
      });
    },
  };
}
