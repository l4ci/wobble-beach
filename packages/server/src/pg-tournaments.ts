import type pg from 'pg';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { decideRegistration, registrationEntry, tournamentReceipt, type TournamentStore } from './tournaments';
import { withAccountTransaction } from './pg-account-transaction';
import { holdsProfile, loadOwnTickets } from './pg-match-store';
import { lockBalances } from './pg-quest-ledger';

/**
 * Podium registrations on PostgreSQL (#1346), one transaction per request. Lock order, numbered as in `lockTicket` of pg-match-store:
 * (1) the own account row, `FOR NO KEY UPDATE` (`withAccountTransaction`; it serialises every registration of the account, so the
 * row reads below cannot race), no seats of other accounts (a local ticket has none), (3) the listed tickets `FOR SHARE` in id order
 * (`loadOwnTickets`: a settlement of one finishes first; nothing here changes a ticket), no ending counts, no ratings, (6) the
 * profile's balance row, created if missing and locked (`lockBalances`), which a concurrent ticket booking of the same profile
 * also takes. The ledger's unique key on the receipt is the last fence. `tournament_matches` rows go with their ticket and account.
 */
export function pgTournamentStore(pool: pg.Pool): TournamentStore {
  return {
    register(proof, device, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = proof.accountId, ids = input.matches.map(m => m.ticketId);
        const tickets = await loadOwnTickets(client, me, ids);
        const registered = await client.query<{ ticket_id: string; receipt: string }>('SELECT ticket_id, receipt FROM tournament_matches WHERE account_id=$1 AND ticket_id = ANY($2::text[])', [me, ids]);
        const decision = decideRegistration(me, input, {
          holdsProfile: await holdsProfile(client, me, input.profileId),
          tickets: new Map(tickets.map(t => [t.id, t])),
          registered: new Map(registered.rows.map(r => [r.ticket_id, r.receipt])),
        });
        if (decision.kind !== 'book') return decision;
        const last = ids[ids.length - 1]!, e = registrationEntry(me, input.profileId, last, input.at, ECONOMY_VERSION);
        await lockBalances(client, [[me, input.profileId]], input.at);
        await client.query('INSERT INTO tournament_matches(ticket_id,account_id,receipt,registered_at) SELECT unnest($1::text[]), $2, $3, $4', [ids, me, tournamentReceipt(last), input.at]);
        await client.query(
          'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,NULL,NULL,$4,$5,$6,$7,$8)',
          [e.accountId, e.profileId, e.ticketId, e.source, e.gold, e.xp, e.economyVersion, e.bookedAt]);
        await client.query('UPDATE ledger_balances SET gold=gold+$3, gold_earned=gold_earned+$3, updated_at=$4 WHERE account_id=$1 AND profile_id=$2', [me, input.profileId, e.gold, input.at]);
        return { kind: 'booked' as const };
      });
    },
    // Nothing to purge: the rows cascade with the ticket (`deleteAccountMatches`) and the account.
    async deleteAllForAccount() {},
  };
}
