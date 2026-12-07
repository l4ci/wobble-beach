import type pg from 'pg';
import type { VerifiedResult } from '@wobble/shared';
import { bookingsOf, onOpening, type LedgerBalance, type LedgerEntry, type LedgerSource, type LedgerStore } from './ledger';
import type { HeldSeats } from './ending-counts';
import type { StoredTicket } from './match-store';

type Client = Pick<pg.PoolClient, 'query'>;

/** Whether an economy epoch is open, read in the caller's transaction (the epoch half of `liveEconomy`). */
export async function epochOpenIn(client: Client): Promise<boolean> {
  return !!(await client.query('SELECT 1 FROM economy_epochs WHERE closed_at IS NULL')).rowCount;
}
/** The open epoch's timestamp, read under the caller's balance-table or balance-row lock so cutover cannot race it. */
export async function openedAtIn(client: Client): Promise<number | null> {
  const opened = (await client.query<{ opened_at: string }>('SELECT opened_at FROM economy_epochs WHERE closed_at IS NULL')).rows[0];
  return opened === undefined ? null : Number(opened.opened_at);
}
interface BalanceRow { account_id: string; profile_id: string; gold: string; xp: string; gold_earned: string; reward_streak: string; reward_level: number }
export interface EntryRow { ticket_id: string | null; request_id: string | null; item_id: string | null; account_id: string; profile_id: string; source: LedgerSource; gold: string; xp: string; economy_version: number; booked_at: string }

const balanceOf = (r: BalanceRow): LedgerBalance =>
  ({ gold: Number(r.gold), xp: Number(r.xp), goldEarned: Number(r.gold_earned), rewardStreak: Number(r.reward_streak), rewardLevel: r.reward_level });
export const entryOf = (r: EntryRow): LedgerEntry => ({
  ticketId: r.ticket_id, accountId: r.account_id, profileId: r.profile_id, source: r.source, gold: Number(r.gold), xp: Number(r.xp),
  economyVersion: r.economy_version, bookedAt: Number(r.booked_at),
  ...(r.request_id === null ? {} : { requestId: r.request_id }), ...(r.item_id === null ? {} : { itemId: r.item_id }),
});
export const pairKey = (a: string, p: string): string => `${a}\u0000${p}`;

/**
 * The one write of a balance row (#2094): the full row, as the settlement (`bookingsOf`) or the posting step (`applyEntries`)
 * computed it from the row read under its lock. The caller holds that row lock (step 6), so nothing moved it in between.
 */
export async function writeBalance(client: Client, accountId: string, profileId: string, b: LedgerBalance, at: number): Promise<void> {
  await client.query('UPDATE ledger_balances SET gold=$3, xp=$4, gold_earned=$5, reward_streak=$6, reward_level=$7, updated_at=$8 WHERE account_id=$1 AND profile_id=$2',
    [accountId, profileId, b.gold, b.xp, b.goldEarned, b.rewardStreak, b.rewardLevel, at]);
}

/** The balance row of (account, profile), locked (the caller already holds it: no new lock, no new order); null without a row. */
export async function lockedBalanceIn(client: Client, accountId: string, profileId: string): Promise<LedgerBalance | null> {
  const r = await client.query<BalanceRow>('SELECT * FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [accountId, profileId]);
  return r.rows[0] ? balanceOf(r.rows[0]) : null;
}

/**
 * The account's entry under a command's request id, any source (a request id is unique per account across commands, migration
 * 025), read in the caller's transaction; null when the id is new. `priorUnder` says what it means for the command.
 */
export async function priorEntryIn(client: Client, accountId: string, requestId: string): Promise<LedgerEntry | null> {
  const r = await client.query<EntryRow>('SELECT * FROM ledger_entries WHERE account_id=$1 AND request_id=$2', [accountId, requestId]);
  return r.rows[0] ? entryOf(r.rows[0]) : null;
}

export const defaultLedgerError = (e: unknown): void => { console.error(`ledger booking failed: ${e instanceof Error ? e.name : 'unknown'}`); };

/** Lock conflicts (deadlock, serialization failure, lock not available, statement timeout while waiting for a row): transient, the whole settlement is retried. */
const LOCK_CONFLICT = new Set(['40P01', '40001', '55P03', '57014']);
export const isLockConflict = (e: unknown): boolean => typeof e === 'object' && e !== null && LOCK_CONFLICT.has((e as { code?: unknown }).code as string);

/**
 * Faults of the database connection or the server, not of one ticket (#1339): SQLSTATE class 08 (connection exception) and 53
 * (insufficient resources: disk, memory, too many connections), 57P01 to 57P04 (shutdown, crash, cannot connect now, database
 * dropped), a Node
 * socket error (`ECONNRESET`, `ECONNREFUSED`, …), and the driver's own errors that carry no SQLSTATE ("Connection terminated
 * unexpectedly", "timeout exceeded when trying to connect", "Cannot use a pool after calling end on the pool" while the server
 * shuts down). The sweep fails its run on these; every other error stays the ticket's.
 */
const CONNECTION_STATE = /^(?:08|53)[0-9A-Z]{3}$|^57P0[1-4]$/;
export const isConnectionFault = (e: unknown): boolean => {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  if (typeof code === 'string') return CONNECTION_STATE.test(code) || /^E[A-Z]+$/.test(code);
  return e instanceof Error && /connection terminated|connection error|trying to connect|not queryable|pool after calling end/i.test(e.message);
};

/**
 * Books a ticket that this transaction settles with `result` (the ledger, #1343), inside the ticket's transaction and under its
 * row lock, so two closings of one ticket cannot both book. Lock order (see `lockTicket` in pg-match-store): the caller holds
 * every seat's account row and the ticket; here each seat's balance row is created if missing and locked in (account, profile)
 * order, so two tickets of one profile book one after the other. A seat already booked for this ticket is skipped; the unique
 * key (ticket, account, profile, source) is the last fence. Under a savepoint: a fault is reported and rolled back, the ticket
 * still settles (shadow: the ledger must never block a verified result). A lock conflict (a statement timeout during the wait for a balance row included) is not swallowed: it fails the whole
 * transaction, so the ticket stays open and the next status read or sweep settles and books it together. `held` (#1445, #1480): each
 * held seat books one `held` row and its balance row stays as it is; the other seat books as usual (`bookingsOf`).
 * `preopen` (#1347 T1) comes from `ticketClosing`: books `preopen` rows and moves no balance. The caller reads the epoch
 * under a ledger_balances table lock conflicting with the opening's exclusive lock, held until the transaction commits.
 */
export async function bookSettled(client: Client, t: StoredTicket, result: VerifiedResult, at: number, idle: readonly [boolean, boolean] | null, held: HeldSeats | null, preopen: boolean, onError: (e: unknown) => void = defaultLedgerError): Promise<void> {
  const seats = ([[t.accountId, t.profileId], [t.opponentAccountId, t.opponentProfileId]] as const)
    .filter((s): s is readonly [string, string] => s[0] !== null && s[1] !== null);
  if (!seats.length) return;
  await client.query('SAVEPOINT ledger_booking');
  try {
    const pairs = [...new Map(seats.map(([a, p]) => [pairKey(a, p), [a, p] as const])).values()].sort(([a1, p1], [a2, p2]) => a1.localeCompare(a2) || p1.localeCompare(p2));
    const balances = new Map<string, LedgerBalance>(), fresh = new Set<string>();
    for (const [a, p] of pairs) {
      const made = await client.query(
        'INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,0,0,0,1,$3) ON CONFLICT DO NOTHING', [a, p, at]);
      if (made.rowCount) fresh.add(pairKey(a, p));
      const row = await client.query<BalanceRow>('SELECT * FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [a, p]);
      balances.set(pairKey(a, p), balanceOf(row.rows[0]!));
    }
    const booked = new Set((await client.query<{ account_id: string; profile_id: string }>('SELECT DISTINCT account_id, profile_id FROM ledger_entries WHERE ticket_id=$1', [t.id]))
      .rows.map(r => pairKey(r.account_id, r.profile_id)));
    // A balance row this booking created reads as none: the settlement starts from the fresh profile, as the memory twin does.
    const sides = bookingsOf(t, result, (a, p) => (fresh.has(pairKey(a, p)) ? null : balances.get(pairKey(a, p)) ?? null), at, idle, held, preopen)
      .filter(b => !booked.has(pairKey(b.accountId, b.profileId)));
    for (const b of sides) {
      for (const e of b.entries) {
        await client.query(
          'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING',
          [e.accountId, e.profileId, e.ticketId, e.source, e.gold, e.xp, e.economyVersion, e.bookedAt]);
      }
      if (b.balance) await writeBalance(client, b.accountId, b.profileId, b.balance, at);
    }
    // A balance row made for a seat that booked nothing (no settlement) or only a held row (#1445) is not kept.
    const paid = new Set(sides.filter(b => b.balance).map(b => pairKey(b.accountId, b.profileId)));
    for (const [a, p] of pairs) if (fresh.has(pairKey(a, p)) && !paid.has(pairKey(a, p))) await client.query('DELETE FROM ledger_balances WHERE account_id=$1 AND profile_id=$2', [a, p]);
    await client.query('RELEASE SAVEPOINT ledger_booking');
  } catch (e) {
    await client.query('ROLLBACK TO SAVEPOINT ledger_booking');
    await client.query('RELEASE SAVEPOINT ledger_booking');
    if (isLockConflict(e)) throw e;
    onError(e);
  }
}

/** The account's ledger rows; called inside the account-deletion purge (the rows also cascade with the account row). */
export async function deleteAccountLedger(client: Client, accountId: string): Promise<void> {
  await client.query('DELETE FROM ledger_entries WHERE account_id=$1', [accountId]);
  await client.query('DELETE FROM ledger_balances WHERE account_id=$1', [accountId]);
}

export function pgLedgerStore(pool: pg.Pool): LedgerStore {
  return {
    async balance(accountId, profileId) {
      const r = await pool.query<BalanceRow>('SELECT * FROM ledger_balances WHERE account_id=$1 AND profile_id=$2', [accountId, profileId]);
      return r.rows[0] ? balanceOf(r.rows[0]) : null;
    },
    async entries(accountId) {
      return (await pool.query<EntryRow>('SELECT * FROM ledger_entries WHERE account_id=$1 ORDER BY id', [accountId])).rows.map(entryOf);
    },
    // One statement, so the epoch, the opening, the sums, the items and the count come from the same snapshot; the index
    // (account_id, profile_id, id) bounds it to the profile's rows after the open epoch's boundary (all its rows without one).
    // Bought items in the order of their first purchase, after the opening's items, as `profileEconomyOf`; `held` (#1445) and
    // `preopen` (#1347 T1) rows were never paid by the server and count nowhere.
    async profileEconomy(accountId, profileId) {
      const r = await pool.query<{ gold: string; xp: string; revision: string; owned: string[]; o_gold: string | null; o_xp: string | null; o_owned: string[] | null }>(
        `WITH ep AS (SELECT epoch, boundary_id FROM economy_epochs WHERE closed_at IS NULL),
              o AS (SELECT gold, xp, owned FROM economy_openings WHERE account_id=$1 AND profile_id=$2 AND epoch=(SELECT epoch FROM ep)),
              e AS (SELECT id, gold, xp, source, item_id FROM ledger_entries
                     WHERE account_id=$1 AND profile_id=$2 AND source NOT IN ('held','preopen') AND id > COALESCE((SELECT boundary_id FROM ep), 0))
         SELECT (SELECT COALESCE(SUM(gold),0) FROM e) AS gold, (SELECT COALESCE(SUM(xp),0) FROM e) AS xp, (SELECT COUNT(*) FROM e) AS revision,
                (SELECT COALESCE(ARRAY_AGG(item_id ORDER BY first), '{}') FROM (SELECT item_id, MIN(id) AS first FROM e WHERE source='purchase' AND item_id IS NOT NULL GROUP BY item_id) p) AS owned,
                (SELECT gold FROM o) AS o_gold, (SELECT xp FROM o) AS o_xp, (SELECT owned FROM o) AS o_owned`,
        [accountId, profileId]);
      const row = r.rows[0]!;
      const rows = { gold: Number(row.gold), xp: Number(row.xp), revision: Number(row.revision), owned: row.owned };
      return onOpening(rows, row.o_owned === null ? null : { gold: Number(row.o_gold), xp: Number(row.o_xp), owned: row.o_owned });
    },
    deleteAllForAccount(accountId) { return deleteAccountLedger(pool, accountId); },
  };
}
