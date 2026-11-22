import type pg from 'pg';
import { NO_ENDINGS, counted, pairOf, type EndingCountStore, type EndingCounts, type EndingKind } from './ending-counts';
import type { StoredTicket } from './match-store';

type Client = Pick<pg.PoolClient, 'query'>;
interface Row { endings: number; diverged: number; interrupted: number; unconfirmed: number; one_receipt: number; departure: number }
const COLUMNS = 'endings, diverged, interrupted, unconfirmed, one_receipt, departure';
const ADD = 'endings=x.endings+1, diverged=x.diverged+EXCLUDED.diverged, interrupted=x.interrupted+EXCLUDED.interrupted, unconfirmed=x.unconfirmed+EXCLUDED.unconfirmed, one_receipt=x.one_receipt+EXCLUDED.one_receipt, departure=x.departure+EXCLUDED.departure, updated_at=EXCLUDED.updated_at';
const rowCounts = (r: Row): EndingCounts => ({ endings: r.endings, diverged: r.diverged, interrupted: r.interrupted, unconfirmed: r.unconfirmed, oneReceipt: r.one_receipt, departure: r.departure });

/**
 * Counts one closing of `kind` of the two-seat online ticket `t` this transaction closes (#1339): both seats' account rows, then
 * the pair's row; the pair's counts with this closing. Lock order (step 4 of `lockTicket` in pg-match-store): the caller holds
 * every seat's account row and the ticket; each upsert locks its row, the accounts in id order, then the pair (keyed lower id
 * first), all before the rating rows (`rateSettled`). Nothing is swallowed: any error fails the settlement, so the ticket stays
 * open and its retry counts it once. A ticket closes once, so it is never counted twice.
 */
export async function countEnding(client: Client, t: StoredTicket, kind: EndingKind, at: number): Promise<EndingCounts> {
  const [lo, hi] = pairOf(t.accountId, t.opponentAccountId!), one = counted(NO_ENDINGS, kind);
  const values = [one.diverged, one.interrupted, one.unconfirmed, one.oneReceipt, one.departure, at];
  for (const a of [lo, hi])
    await client.query(`INSERT INTO account_endings AS x(account_id, ${COLUMNS}, updated_at) VALUES($1,1,$2,$3,$4,$5,$6,$7) ON CONFLICT (account_id) DO UPDATE SET ${ADD}`, [a, ...values]);
  const pair = await client.query<Row>(
    `INSERT INTO pair_endings AS x(account_lo, account_hi, ${COLUMNS}, updated_at) VALUES($1,$2,1,$3,$4,$5,$6,$7,$8) ON CONFLICT (account_lo, account_hi) DO UPDATE SET ${ADD} RETURNING ${COLUMNS}`,
    [lo, hi, ...values]);
  return rowCounts(pair.rows[0]!);
}

/** The rows go with the account row (FK cascade), so the deletion store needs no explicit purge; `deleteAllForAccount` is the explicit twin. */
export function pgEndingCountStore(pool: pg.Pool): EndingCountStore {
  return {
    async account(accountId) {
      const r = (await pool.query<Row>(`SELECT ${COLUMNS} FROM account_endings WHERE account_id=$1`, [accountId])).rows[0];
      return r ? rowCounts(r) : null;
    },
    async pair(a, b) {
      const r = (await pool.query<Row>(`SELECT ${COLUMNS} FROM pair_endings WHERE account_lo=$1 AND account_hi=$2`, pairOf(a, b))).rows[0];
      return r ? rowCounts(r) : null;
    },
    async deleteAllForAccount(accountId) {
      await pool.query('DELETE FROM pair_endings WHERE account_lo=$1 OR account_hi=$1', [accountId]);
      await pool.query('DELETE FROM account_endings WHERE account_id=$1', [accountId]);
    },
  };
}
