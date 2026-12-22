import type pg from 'pg';
import type { VerifiedResult } from '@wobble/shared';
import { PAID_ROW_SQL, applyEntries, bookingsOf, onOpening, type LedgerBalance, type LedgerEntry, type LedgerSource, type LedgerStore } from './ledger';
import type { HeldSeats } from './ending-counts';
import type { StoredTicket } from './match-store';
import { enterStep, lockBalanceRow, rowKey } from './pg-locks';
import { isLockConflict } from './store-faults';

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
export const pairKey = (a: string, p: string): string => rowKey(a, p);

/**
 * The one write of a balance row (#2094): the full row, as the settlement (`bookingsOf`) or the posting step (`applyEntries`)
 * computed it from the row read under its lock. The caller holds that row lock (step 6), so nothing moved it in between.
 */
export async function writeBalance(client: Client, accountId: string, profileId: string, b: LedgerBalance, at: number): Promise<void> {
  await client.query('UPDATE ledger_balances SET gold=$3, xp=$4, gold_earned=$5, reward_streak=$6, reward_level=$7, updated_at=$8 WHERE account_id=$1 AND profile_id=$2',
    [accountId, profileId, b.gold, b.xp, b.goldEarned, b.rewardStreak, b.rewardLevel, at]);
}

/** The balance row of (account, profile), locked: the shop's step `balances`; in the posting step the caller already holds it, so no new lock and no new order. Null without a row. */
export async function lockedBalanceIn(client: Client, accountId: string, profileId: string): Promise<LedgerBalance | null> {
  const r = await lockBalanceRow<BalanceRow>(client, accountId, profileId);
  return r ? balanceOf(r) : null;
}

const byPair = ([a1, p1]: readonly [string, string], [a2, p2]: readonly [string, string]): number => a1.localeCompare(a2) || p1.localeCompare(p2);

/** `lockBalances` with the balances it read under the locks (`fresh` rows included, as created). */
async function lockBalancesIn(client: Client, pairs: readonly (readonly [string, string])[], at: number): Promise<{ fresh: Set<string>; balances: Map<string, LedgerBalance> }> {
  const ordered = [...new Map(pairs.map(([a, p]) => [pairKey(a, p), [a, p] as const])).values()].sort(byPair);
  enterStep(client, 'balances', ordered.map(([a, p]) => pairKey(a, p)));
  const fresh = new Set<string>(), balances = new Map<string, LedgerBalance>();
  for (const [a, p] of ordered) {
    const made = await client.query(
      'INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,0,0,0,1,$3) ON CONFLICT DO NOTHING', [a, p, at]);
    if (made.rowCount) fresh.add(pairKey(a, p));
    balances.set(pairKey(a, p), balanceOf((await lockBalanceRow<BalanceRow>(client, a, p))!));
  }
  return { fresh, balances };
}

/**
 * Creates (if missing) and locks the balance rows of `pairs` in (account, profile) order: step `balances` of the lock order
 * (pg-locks), and the lock every quest write of a profile takes before its `quest_state` row (step `quest-state`), so two writers
 * of one profile's quests wait on the balance row and the state row is never inserted twice. The pairs whose row this call created.
 */
export async function lockBalances(client: Client, pairs: readonly (readonly [string, string])[], at: number): Promise<Set<string>> {
  return (await lockBalancesIn(client, pairs, at)).fresh;
}

/**
 * The one posting step of a reward or purchase on PostgreSQL (#1821, #2094): inserts `rows` in order, then per (account, profile)
 * that got a row reads its balance row and writes the full row `applyEntries` leaves (`writeBalance`, `updated_at` = `at`): a paid
 * row's gold counts, a spend leaves `gold_earned`, an unpaid row (`held`, `preopen`) moves nothing. The caller holds the balance rows
 * (`lockBalances`, or the shop's `lockedBalanceIn`), so the read takes no new lock. `repeat`: `skip` lets a row whose receipt or request
 * id the unique keys already hold insert nothing and move nothing (ON CONFLICT DO NOTHING, which is why `applyEntries` sees no
 * booked rows here); `throw` lets the unique violation fail the transaction, the last fence of a source whose own reads under its
 * locks already exclude a repeat. The number of rows inserted.
 */
export async function pgPostEntries(client: Client, rows: readonly LedgerEntry[], at: number, repeat: 'skip' | 'throw'): Promise<number> {
  const inserted = new Map<string, LedgerEntry[]>();
  let n = 0;
  for (const e of rows) {
    const booked = await client.query(
      `INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)${repeat === 'skip' ? ' ON CONFLICT DO NOTHING' : ''}`,
      [e.accountId, e.profileId, e.ticketId, e.requestId ?? null, e.itemId ?? null, e.source, e.gold, e.xp, e.economyVersion, e.bookedAt]);
    if (!booked.rowCount) continue;
    n++;
    const k = pairKey(e.accountId, e.profileId);
    inserted.set(k, [...(inserted.get(k) ?? []), e]);
  }
  for (const list of inserted.values()) {
    const { accountId, profileId } = list[0]!, before = await lockedBalanceIn(client, accountId, profileId);
    // No balance row (a purchase of a profile that never booked): nothing to write, as the former UPDATE matched no row.
    if (before) await writeBalance(client, accountId, profileId, applyEntries(before, [], list).balance, at);
  }
  return n;
}

/**
 * The account's entry under a command's request id, any source (a request id is unique per account across commands, migration
 * 025), read in the caller's transaction; null when the id is new. `priorUnder` says what it means for the command.
 */
export async function priorEntryIn(client: Client, accountId: string, requestId: string): Promise<LedgerEntry | null> {
  const r = await client.query<EntryRow>('SELECT * FROM ledger_entries WHERE account_id=$1 AND request_id=$2', [accountId, requestId]);
  return r.rows[0] ? entryOf(r.rows[0]) : null;
}

/** Receipt state read under the caller's existing account/balance locks during settlement. The frozen opening baseline
 * survives later save replacement. Ordinary shadow stats writes do not suppress a verified shadow reward. */
export async function firstWinPaidIn(client: Client, accountId: string, profileId: string): Promise<boolean> {
  const r = await client.query<{ paid: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM ledger_entries WHERE account_id=$1 AND profile_id=$2 AND source='first-win')
       OR EXISTS (SELECT 1 FROM achievement_progress WHERE account_id=$1 AND profile_id=$2 AND baseline_stats->'firstWinGold'='true'::jsonb)
       AS paid`,
    [accountId, profileId]);
  return r.rows[0]!.paid;
}

export const defaultLedgerError = (e: unknown): void => { console.error(`ledger booking failed: ${e instanceof Error ? e.name : 'unknown'}`); };

/**
 * Books a ticket that this transaction settles with `result` (the ledger, #1343), inside the ticket's transaction and under its
 * row lock, so two closings of one ticket cannot both book. Lock order (`LOCK_ORDER` in pg-locks): the caller holds
 * every seat's account row and the ticket; here each seat's balance row is created if missing and locked in (account, profile)
 * order, before the savepoint, so two tickets of one profile book one after the other and a rolled-back booking keeps them (#2359). A seat already booked for this ticket is skipped; the unique
 * key (ticket, account, profile, source) is the last fence. Any fault while taking the balance locks fails the transaction. The booking then runs under a savepoint: a fault is reported and rolled back, the ticket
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
  const pairs = [...new Map(seats.map(([a, p]) => [pairKey(a, p), [a, p] as const])).values()].sort(byPair);
  // Step `balances` before the savepoint (#2359): a rolled-back booking keeps these rows locked, so the quest credit and the
  // career booking take them again while holding them, never after `progress`.
  const { fresh, balances } = await lockBalancesIn(client, pairs, at);
  // A balance row made for a seat that booked nothing (no settlement, a held row only #1445, a fault) is not kept. Deleted, it
  // stays locked until the transaction ends.
  const dropFresh = async (paid: ReadonlySet<string>): Promise<void> => {
    for (const [a, p] of pairs) if (fresh.has(pairKey(a, p)) && !paid.has(pairKey(a, p))) await client.query('DELETE FROM ledger_balances WHERE account_id=$1 AND profile_id=$2', [a, p]);
  };
  await client.query('SAVEPOINT ledger_booking');
  try {
    const firstWins = new Set<string>();
    for (const [a, p] of pairs) if (await firstWinPaidIn(client, a, p)) firstWins.add(pairKey(a, p));
    const booked = new Set((await client.query<{ account_id: string; profile_id: string }>('SELECT DISTINCT account_id, profile_id FROM ledger_entries WHERE ticket_id=$1', [t.id]))
      .rows.map(r => pairKey(r.account_id, r.profile_id)));
    // A balance row this booking created reads as none: the settlement starts from the fresh profile, as the memory twin does.
    const sides = bookingsOf(t, result, (a, p) => (fresh.has(pairKey(a, p)) ? null : balances.get(pairKey(a, p)) ?? null), at, idle, held, preopen, (a, p) => firstWins.has(pairKey(a, p)))
      .filter(b => !booked.has(pairKey(b.accountId, b.profileId)));
    for (const b of sides) {
      for (const e of b.entries) {
        await client.query(
          'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING',
          [e.accountId, e.profileId, e.ticketId, e.source, e.gold, e.xp, e.economyVersion, e.bookedAt]);
      }
      if (b.balance) await writeBalance(client, b.accountId, b.profileId, b.balance, at);
    }
    await dropFresh(new Set(sides.filter(b => b.balance).map(b => pairKey(b.accountId, b.profileId))));
    await client.query('RELEASE SAVEPOINT ledger_booking');
  } catch (e) {
    await client.query('ROLLBACK TO SAVEPOINT ledger_booking');
    await client.query('RELEASE SAVEPOINT ledger_booking');
    if (isLockConflict(e)) throw e;
    onError(e);
    await dropFresh(new Set());
  }
}

/** The account's ledger rows; called inside the account-deletion purge (the rows also cascade with the account row). */
export async function deleteAccountLedger(client: Client, accountId: string): Promise<void> {
  await client.query('DELETE FROM ledger_entries WHERE account_id=$1', [accountId]);
  await client.query('DELETE FROM ledger_balances WHERE account_id=$1', [accountId]);
}

export function pgLedgerStore(pool: pg.Pool): LedgerStore {
  return {
    firstWinPaid(accountId, profileId) { return firstWinPaidIn(pool, accountId, profileId); },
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
    // `preopen` (#1347 T1) rows were never paid by the server and count nowhere. Imported zero first-win receipts are
    // metadata too: no sums, owned items or paid economy revision.
    async profileEconomy(accountId, profileId) {
      const r = await pool.query<{ gold: string; xp: string; revision: string; owned: string[]; o_gold: string | null; o_xp: string | null; o_owned: string[] | null }>(
        `WITH ep AS (SELECT epoch, boundary_id FROM economy_epochs WHERE closed_at IS NULL),
              o AS (SELECT gold, xp, owned FROM economy_openings WHERE account_id=$1 AND profile_id=$2 AND epoch=(SELECT epoch FROM ep)),
              e AS (SELECT id, gold, xp, source, item_id FROM ledger_entries
                     WHERE account_id=$1 AND profile_id=$2 AND ${PAID_ROW_SQL} AND id > COALESCE((SELECT boundary_id FROM ep), 0))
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
