import type pg from 'pg';
import type { VerifiedResult } from '@wobble/shared';
import { withAccountTransaction } from './pg-account-transaction';
import { RATING_START, eloStep, type Rating, type RatingChange, type RatingStore } from './rating';
import type { StoredTicket } from './match-store';

type Client = Pick<pg.PoolClient, 'query'>;
interface Row { account_id: string; rating: number; games: number }

/**
 * Rates both seats of a ranked ticket this transaction settles with `result` (#1331), under the ticket's row lock. Lock order
 * (step 5 of `lockTicket` in pg-match-store): the caller holds every seat's account row, the ticket and the ending counts (step 4); here each seat's rating
 * row is created if missing and both are locked in account-id order, before the ledger's balance rows (`bookSettled`). Two
 * settlements that share an account therefore rate one after the other. Nothing is swallowed: any error, a lock conflict or a
 * statement timeout (57014) included, fails the whole settlement, so the ticket stays open and its retry (the next request or
 * sweep) settles and rates it together. Never called twice for one ticket: the ticket closes once, and the result row's
 * primary key refuses a second settlement in any case.
 */
export async function rateSettled(client: Client, t: StoredTicket, result: VerifiedResult, at: number): Promise<void> {
  if (t.accountId === null || t.opponentAccountId === null) return;
  const seats = [t.accountId, t.opponentAccountId] as const, ordered = [...seats].sort();
  for (const a of ordered) await client.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,$2,0,$3) ON CONFLICT DO NOTHING', [a, RATING_START, at]);
  const rows = await client.query<Row>('SELECT account_id, rating, games FROM ratings WHERE account_id = ANY($1::uuid[]) ORDER BY account_id FOR UPDATE', [ordered]);
  const before = new Map(rows.rows.map(r => [r.account_id, { rating: r.rating, games: r.games }]));
  const next = eloStep([before.get(seats[0])!, before.get(seats[1])!], result.winner);
  for (const side of [0, 1] as const) {
    await client.query('UPDATE ratings SET rating=$2, games=$3, updated_at=$4 WHERE account_id=$1', [seats[side], next[side].rating, next[side].games, at]);
    // The seat's step (#1424), from the row this transaction holds FOR UPDATE: it rolls back with the settlement.
    await client.query('INSERT INTO rating_changes(ticket_id,account_id,rating_before,rating_after,games,created_at) VALUES($1,$2,$3,$4,$5,$6)',
      [t.id, seats[side], before.get(seats[side])!.rating, next[side].rating, next[side].games, at]);
  }
}

/**
 * Keeps an unrated step for both seats of a ranked ticket this transaction settles without changing a rating (#1424, held by
 * the suspicious-pair rule): the end screen then says "no change" instead of waiting. Under the ticket's row lock, like
 * `rateSettled`; the rating rows are not touched.
 */
export async function holdSettled(client: Client, t: StoredTicket, at: number): Promise<void> {
  if (t.accountId === null || t.opponentAccountId === null) return;
  for (const a of [t.accountId, t.opponentAccountId])
    await client.query('INSERT INTO rating_changes(ticket_id,account_id,created_at) VALUES($1,$2,$3)', [t.id, a, at]);
}

/** The rows (rating and steps) go with the account row (FK cascade), so the deletion store needs no explicit purge; `deleteAllForAccount` is the explicit twin. */
export function pgRatingStore(pool: pg.Pool): RatingStore {
  return {
    read(proof, device) {
      return withAccountTransaction(pool, proof, device, async client => {
        const r = (await client.query<Row>('SELECT account_id, rating, games FROM ratings WHERE account_id=$1', [proof.accountId])).rows[0];
        return r ? ({ rating: r.rating, games: r.games } satisfies Rating) : null;
      }, 'share');
    },
    change(proof, device, ticketId) {
      return withAccountTransaction(pool, proof, device, async client => {
        const r = (await client.query<{ rating_before: number | null; rating_after: number | null; games: number | null }>(
          'SELECT rating_before, rating_after, games FROM rating_changes WHERE account_id=$1 AND ticket_id=$2', [proof.accountId, ticketId])).rows[0];
        if (!r) return null;
        return (r.rating_before === null || r.rating_after === null || r.games === null
          ? { kind: 'unrated' } : { kind: 'rated', before: r.rating_before, after: r.rating_after, games: r.games }) satisfies RatingChange;
      }, 'share');
    },
    async deleteAllForAccount(accountId) {
      await pool.query('DELETE FROM rating_changes WHERE account_id=$1', [accountId]);
      await pool.query('DELETE FROM ratings WHERE account_id=$1', [accountId]);
    },
  };
}
