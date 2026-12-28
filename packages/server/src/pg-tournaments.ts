import type pg from 'pg';
import { startMarkSince } from './db';
import { issuedBeforeOpening } from './issued-before-opening';
import { lockBalances, openedAtIn, pgPostEntries } from './pg-ledger';
import { lockBracket, lockOwnAccount } from './pg-locks';
import { withTransaction } from './pg-transaction';
import type { EconomyReader } from './economy-cutover';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { decideRegistration, onlinePrizeEntry, onlinePrizeReceipt, priorPrize, registrationEntry, type StoredBracket, type TournamentStore } from './tournaments';
import { holdsProfile, withAccountTransaction } from './pg-account-transaction';
import { loadOwnTickets } from './pg-match-store';

interface BracketRow { id: string; account_id: string; format: StoredBracket['format']; players: number; issued_at: string; paid_at: string | null; paid_profile_id: string | null; final_ticket_id: string | null }
const rowBracket = (r: BracketRow): StoredBracket => ({
  id: r.id, accountId: r.account_id, format: r.format, players: r.players, issuedAt: Number(r.issued_at),
  paid: r.paid_at === null ? null : { at: Number(r.paid_at), profileId: r.paid_profile_id!, finalTicketId: r.final_ticket_id! },
});

/**
 * Brackets and podium registrations on PostgreSQL (#1346, #1497), one transaction per request. Lock order, numbered as in `LOCK_ORDER`
 * of pg-locks: (1) the own account row, `FOR NO KEY UPDATE` (`withAccountTransaction`; it serialises every bracket, ticket
 * issue and registration of the account, so the row reads below cannot race), no seats of other accounts (a local ticket has none),
 * (2) the bracket row `FOR UPDATE` (a ticket issue reads it `FOR SHARE` under the same account row), (3) the listed tickets
 * `FOR SHARE` in id order (`loadOwnTickets`: a settlement of one finishes first; nothing here changes a ticket), no ending counts,
 * no ratings (the listed tickets and every ticket of the bracket, one statement), (6) the profile's balance row, created if missing and locked (`lockBalances`), which a concurrent ticket booking of
 * the same profile also takes. The bracket's `paid_*` columns pay it once; the ledger's unique key on the receipt is the last
 * fence. The bracket rows go with the account (`tournament_brackets.account_id`, and their tickets with them).
 */
export function pgTournamentStore(pool: pg.Pool, isLive: EconomyReader): TournamentStore {
  return {
    openBracket(proof, device, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        await client.query('INSERT INTO tournament_brackets(id,account_id,format,players,issued_at) VALUES($1,$2,$3,$4,$5)', [input.id, proof.accountId, input.format, input.players, input.at]);
        return { kind: 'ok' as const, bracket: { id: input.id, accountId: proof.accountId, format: input.format, players: input.players, issuedAt: input.at, paid: null } };
      });
    },
    register(proof, device, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = proof.accountId, ids = input.matches.map(m => m.ticketId);
        const found = await lockBracket<BracketRow>(client, input.bracketId, me, 'update');
        // The bracket's tickets too (a path must list every one of the profile's); no new one can be issued while the bracket row is held.
        const inBracket = (await client.query<{ id: string }>('SELECT id FROM match_tickets WHERE bracket_id=$1 AND account_id=$2', [input.bracketId, me])).rows.map(r => r.id);
        const tickets = await loadOwnTickets(client, me, [...new Set([...ids, ...inBracket])]);
        const decision = decideRegistration(me, input, {
          holdsProfile: await holdsProfile(client, me, input.profileId),
          bracket: found ? rowBracket(found) : null,
          tickets: new Map(tickets.filter(t => ids.includes(t.id)).map(t => [t.id, t])),
          bracketTickets: tickets.filter(t => t.bracketId === input.bracketId),
          startMarkSince: await startMarkSince(client),
        });
        if (decision.kind !== 'book') return decision;
        await lockBalances(client, [[me, input.profileId]], input.at);
        // Read under the balance lock: an opening holds ledger_balances exclusively, so it is either done or not begun.
        const openedAt = await openedAtIn(client);
        const final = tickets.find(t => t.id === ids[ids.length - 1])!;
        const e = registrationEntry(me, input.profileId, input.bracketId, input.at, ECONOMY_VERSION, issuedBeforeOpening(final.issuedAt, openedAt));
        await client.query('UPDATE tournament_brackets SET paid_at=$2, paid_profile_id=$3, final_ticket_id=$4 WHERE id=$1', [input.bracketId, input.at, input.profileId, ids[ids.length - 1]]);
        // A `preopen` row books and moves nothing (the posting step's unpaid rule).
        await pgPostEntries(client, [e], input.at, 'throw');
        return { kind: 'booked' as const };
      });
    },
    bookOnline(input) {
      const { accountId, profileId, since, at } = input;
      return withTransaction(pool, async client => {
        // The account row first: two bookings for one account follow each other, so the second one reads the first one's entry.
        if (!(await lockOwnAccount(client, accountId, 'FOR NO KEY UPDATE')) || !(await holdsProfile(client, accountId, profileId))) return { kind: 'none' as const };
        if ((await client.query('SELECT 1 FROM pending_account_deletions WHERE account_id=$1', [accountId])).rowCount) return { kind: 'none' as const };
        await lockBalances(client, [[accountId, profileId]], at);
        // Read under the balance lock, as in `register`.
        const openedAt = await openedAtIn(client);
        if (openedAt === null || !(await isLive(async () => true)) || issuedBeforeOpening(since, openedAt)) return { kind: 'none' as const };
        const prior = (await client.query<{ gold: string; booked_at: string }>("SELECT gold, booked_at FROM ledger_entries WHERE account_id=$1 AND ticket_id=$2 AND source='tournament'", [accountId, onlinePrizeReceipt(at)])).rows[0];
        if (prior) return priorPrize({ gold: Number(prior.gold), bookedAt: Number(prior.booked_at) }, at);
        const entry = onlinePrizeEntry(input, ECONOMY_VERSION);
        await pgPostEntries(client, [entry], at, 'throw');
        return { kind: 'paid' as const, gold: entry.gold };
      });
    },
    // Nothing to purge: the rows cascade with the account (`tournament_brackets.account_id`).
    async deleteAllForAccount() {},
  };
}
