import type pg from 'pg';
import { NO_ENDINGS, NO_PAIR, countedFor, countedPair, pairFor, pairOf, type Ending, type EndingCountStore, type EndingCounts, type PairRow } from './ending-counts';
import type { StoredTicket } from './match-store';
import { enterStep, rowKey } from './pg-locks';

type Client = Pick<pg.PoolClient, 'query'>;
interface Kinds { endings: number; diverged: number; interrupted: number; unconfirmed: number; one_receipt: number; departure: number; ranked_results: number }
const KINDS = ['endings', 'diverged', 'interrupted', 'unconfirmed', 'one_receipt', 'departure', 'ranked_results'] as const;
const ACCOUNT = [...KINDS, 'ranked_suspect'] as const, PAIR = [...KINDS, 'suspect_lo', 'suspect_hi'] as const;
const add = (columns: readonly string[]): string => `${columns.map(c => `${c}=x.${c}+EXCLUDED.${c}`).join(', ')}, updated_at=EXCLUDED.updated_at`;
const kindsOf = (r: Kinds) => ({ endings: r.endings, diverged: r.diverged, interrupted: r.interrupted, unconfirmed: r.unconfirmed, oneReceipt: r.one_receipt, departure: r.departure, rankedResults: r.ranked_results });
const accountCounts = (r: Kinds & { ranked_suspect: number }): EndingCounts => ({ ...kindsOf(r), rankedSuspect: r.ranked_suspect });
const pairRow = (r: Kinds & { account_lo: string; account_hi: string; suspect_lo: number; suspect_hi: number }): PairRow =>
  ({ ...kindsOf(r), rankedSuspect: [r.suspect_lo, r.suspect_hi], accounts: [r.account_lo, r.account_hi] });

/**
 * Counts one closing `e` of the two-seat online ticket `t` this transaction closes (#1339): both seats' account rows, then the
 * pair's row; the pair's row with this closing. Lock order (step `ending-counts` in pg-locks; its upserts take the row locks, so it names the step itself): the caller holds every
 * seat's account row and the ticket; each upsert locks its row, the accounts in id order, then the pair (keyed lower id first),
 * all before the rating rows (`rateSettled`). Nothing is swallowed: any error fails the settlement, so the ticket stays open and
 * its retry counts it once. A ticket closes once, so it is never counted twice.
 */
export async function countEnding(client: Client, t: StoredTicket, e: Ending, at: number): Promise<PairRow> {
  const ids = pairOf(t.accountId!, t.opponentAccountId!);
  enterStep(client, 'ending-counts', [...ids, rowKey(...ids)]);
  for (const a of ids) {
    const c = countedFor(NO_ENDINGS, e, a);
    await client.query(`INSERT INTO account_endings AS x(account_id, ${ACCOUNT.join(', ')}, updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (account_id) DO UPDATE SET ${add(ACCOUNT)}`,
      [a, c.endings, c.diverged, c.interrupted, c.unconfirmed, c.oneReceipt, c.departure, c.rankedResults, c.rankedSuspect, at]);
  }
  const c = countedPair(NO_PAIR, e, ids);
  const row = await client.query<Parameters<typeof pairRow>[0]>(
    `INSERT INTO pair_endings AS x(account_lo, account_hi, ${PAIR.join(', ')}, updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (account_lo, account_hi) DO UPDATE SET ${add(PAIR)}
      RETURNING account_lo, account_hi, ${PAIR.join(', ')}`,
    [...ids, c.endings, c.diverged, c.interrupted, c.unconfirmed, c.oneReceipt, c.departure, c.rankedResults, c.rankedSuspect[0], c.rankedSuspect[1], at]);
  return pairRow(row.rows[0]!);
}

/** The rows go with the account row (FK cascade), so the deletion store needs no explicit purge; `deleteAllForAccount` is the explicit twin. */
export function pgEndingCountStore(pool: pg.Pool): EndingCountStore {
  return {
    async account(accountId) {
      const r = (await pool.query<Parameters<typeof accountCounts>[0]>(`SELECT ${ACCOUNT.join(', ')} FROM account_endings WHERE account_id=$1`, [accountId])).rows[0];
      return r ? accountCounts(r) : null;
    },
    async pair(a, b) {
      const r = (await pool.query<Parameters<typeof pairRow>[0]>(`SELECT account_lo, account_hi, ${PAIR.join(', ')} FROM pair_endings WHERE account_lo=$1 AND account_hi=$2`, pairOf(a, b))).rows[0];
      return r ? pairFor(pairRow(r), a) : null;
    },
    async deleteAllForAccount(accountId) {
      await pool.query('DELETE FROM pair_endings WHERE account_lo=$1 OR account_hi=$1', [accountId]);
      await pool.query('DELETE FROM account_endings WHERE account_id=$1', [accountId]);
    },
  };
}
