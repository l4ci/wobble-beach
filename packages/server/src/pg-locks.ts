import type pg from 'pg';
import type { RankedMode } from '@wobble/shared';

type Client = Pick<pg.PoolClient, 'query'>;

/**
 * The global lock order of PostgreSQL row locks: a transaction that takes several of these takes them in this order, through the
 * functions below (each names its step), never back. Other modules cite the steps by these numbers. Two transactions that both follow it cannot wait on each other in a cycle.
 *
 *   1  own-account    the requester's own account rows (`withAccountTransaction`, FOR NO KEY UPDATE, or FOR SHARE for a pure read;
 *                     `withAccountsTransaction`: several, in id order). The sweep and the referral payout have none.
 *   2  seat-accounts  every seat's account row in id order, FOR KEY SHARE (the sweep: FOR SHARE SKIP LOCKED).
 *   2a bracket        a podium registration's bracket row FOR UPDATE, or a ticket issue's FOR SHARE (#1346).
 *   2b referral       the referral payout's referral row (#1703). No transaction takes both `bracket` and `referral`.
 *   3  ticket         the ticket row FOR UPDATE (`lockTicket`), or a registration's tickets FOR SHARE in id order.
 *   4  ending-counts  a closing of a two-seat online ticket only: the ending counts (`countEnding`, #1339), both seats' account rows
 *                     in id order, then the pair's row (keyed lower id first), each locked by its upsert.
 *   5  ratings        a ranked settlement only: both seats' rating rows in account-id order, FOR UPDATE (`rateSettled`, #1331), in
 *                     the table of the ticket's mode (#2926): a ticket has one mode, so no transaction locks rows of both tables.
 *   6  balances       the ledger balance rows in (account, profile) order (`lockBalances`, `bookSettled`), created if missing.
 *   7  progress       the achievement progress rows in (account, profile) order (`creditProgress`, #1481).
 *   8  quest-state    the quest state rows in (account, profile) order (`creditQuests`, the quest visit and claim, #1345).
 *
 * `seat-accounts` is what the ledger's foreign keys to `accounts` take on insert. Taken after the ticket, it waited for the other
 * seat's request, which holds that account and waits for the ticket: a deadlock (#1343). KEY SHARE does not conflict with a
 * request's NO KEY UPDATE, so two seats' requests never wait on each other's account; only a deletion or a login (FOR UPDATE)
 * makes the step wait, and neither holds a ticket while it does.
 *
 * Table locks on `ledger_balances` (`lockBalanceTable`) sit outside the row order: a settlement takes ROW EXCLUSIVE before its
 * closing effects, which excludes the economy cutover (EXCLUSIVE) for the epoch read; it creates no rows and orders no seat locks.
 * The account domain (login, role change, logout, deletion: account → device → session) locks account rows FOR UPDATE in
 * transactions that take no later step; advisory locks guard their own keys.
 *
 * A transaction may take rows of an earlier step again when it already holds them: the settlement's quest credit and career
 * booking take the seats' balance rows again after `progress`. A ROLLBACK TO SAVEPOINT gives back the rows taken after the
 * savepoint, so `bookSettled` takes the balance rows before its savepoint: a rolled-back booking still holds them (#2359).
 * `enterStep` checks this order at run time; see there.
 */
export const LOCK_ORDER = ['own-account', 'seat-accounts', 'bracket', 'referral', 'ticket', 'ending-counts', 'ratings', 'balances', 'progress', 'quest-state'] as const;
export type LockStep = (typeof LOCK_ORDER)[number];

/** A lock taken against `LOCK_ORDER`: a programming error, and the deadlock it risks. */
export class LockOrderError extends Error {
  override name = 'LockOrderError';
}

/** The key of one locked row in the order check: its key columns, joined. */
export const rowKey = (...parts: readonly string[]): string => parts.join('\u0000');

interface Held { rank: number; keys: Map<LockStep, Set<string>> }
const held = new WeakMap<object, Held>();

/** Starts the order check afresh on `client`: `inTransaction` calls it when a transaction begins and when it ends. */
export function resetLockOrder(client: object): void {
  held.delete(client);
}

/**
 * Records that the transaction on `client` takes step `step` on the rows `keys`. A row of an earlier step than one already held,
 * and not held yet, breaks the order: outside production it throws `LockOrderError` (which `isLockConflict` counts, so a savepoint
 * does not swallow it and the whole transaction fails, as the deadlock would), in production it is logged and the lock is taken.
 * The check is per transaction and only as precise as the steps it is told about: a savepoint rolled back keeps its rows here
 * unless `releaseStep` gives them back, and locks an INSERT or a foreign key takes on their own are not seen.
 */
export function enterStep(client: object, step: LockStep, keys: readonly string[]): void {
  const rank = LOCK_ORDER.indexOf(step), h = held.get(client) ?? { rank: -1, keys: new Map<LockStep, Set<string>>() };
  held.set(client, h);
  const mine = h.keys.get(step) ?? new Set<string>();
  if (rank < h.rank && keys.some(k => !mine.has(k))) {
    const message = `lock order violation: ${step} after ${LOCK_ORDER[h.rank]}`;
    if (process.env.NODE_ENV !== 'production') throw new LockOrderError(message);
    console.error(message);
  }
  for (const k of keys) mine.add(k);
  h.keys.set(step, mine);
  h.rank = Math.max(h.rank, rank);
}

/** Gives back every row of `step` (a ROLLBACK TO SAVEPOINT released them): the latest step still held is the bar again. */
export function releaseStep(client: object, step: LockStep): void {
  const h = held.get(client);
  if (!h) return;
  h.keys.delete(step);
  h.rank = Math.max(-1, ...[...h.keys.keys()].map(s => LOCK_ORDER.indexOf(s)));
}

/** Step `own-account`: the requester's account row; false without one. */
export async function lockOwnAccount(client: Client, accountId: string, mode: 'FOR SHARE' | 'FOR NO KEY UPDATE'): Promise<boolean> {
  enterStep(client, 'own-account', [accountId]);
  return !!(await client.query(`SELECT id FROM accounts WHERE id=$1 ${mode}`, [accountId])).rowCount;
}

/** Step `seat-accounts`: the accounts' rows in id order. `share-skip-locked` (the sweep) skips a row another transaction holds. The number locked. */
export async function lockSeatAccounts(client: Client, accounts: readonly string[], mode: 'key-share' | 'share-skip-locked'): Promise<number> {
  enterStep(client, 'seat-accounts', accounts);
  const clause = mode === 'key-share' ? 'FOR KEY SHARE' : 'FOR SHARE SKIP LOCKED';
  return (await client.query(`SELECT id FROM accounts WHERE id = ANY($1::uuid[]) ORDER BY id ${clause}`, [accounts])).rowCount ?? 0;
}

/** Step `bracket`: the account's bracket row, FOR UPDATE to change it or FOR SHARE to read it. */
export async function lockBracket<R extends pg.QueryResultRow>(client: Client, id: string, accountId: string, mode: 'update' | 'share'): Promise<R | undefined> {
  enterStep(client, 'bracket', [id]);
  return (await client.query<R>(`SELECT * FROM tournament_brackets WHERE id=$1 AND account_id=$2 ${mode === 'update' ? 'FOR UPDATE' : 'FOR SHARE'}`, [id, accountId])).rows[0];
}

/** Step `referral`: the invitee's unpaid referral row, FOR UPDATE. */
export async function lockReferral<R extends pg.QueryResultRow>(client: Client, invitee: string): Promise<R | undefined> {
  enterStep(client, 'referral', [invitee]);
  return (await client.query<R>('SELECT id, inviter_account_id, bound_at FROM referrals WHERE invitee_account_id=$1 AND paid_at IS NULL FOR UPDATE', [invitee])).rows[0];
}

/** Step `ticket`: the ticket row's seats, FOR UPDATE. */
export async function lockTicketRow<R extends pg.QueryResultRow>(client: Client, id: string): Promise<R | undefined> {
  enterStep(client, 'ticket', [id]);
  return (await client.query<R>('SELECT account_id, opponent_account_id FROM match_tickets WHERE id=$1 FOR UPDATE', [id])).rows[0];
}

/** Step `ticket`: the account's tickets among `ids`, FOR SHARE in id order (a podium registration). */
export async function lockOwnTickets(client: Client, ids: readonly string[], accountId: string): Promise<void> {
  enterStep(client, 'ticket', ids);
  await client.query('SELECT id FROM match_tickets WHERE id = ANY($1::text[]) AND account_id=$2 ORDER BY id FOR SHARE', [ids, accountId]);
}

/** Step `ticket` for the sweep: `select` (a read of ticket `t` by id `$1`) FOR UPDATE OF t SKIP LOCKED; none when another transaction holds it. */
export async function lockSweptTicket<R extends pg.QueryResultRow>(client: Client, select: string, id: string): Promise<R | undefined> {
  enterStep(client, 'ticket', [id]);
  return (await client.query<R>(`${select} FOR UPDATE OF t SKIP LOCKED`, [id])).rows[0];
}

/** The rating table of each ranked mode (#2926): `ratings` has been Classic all along. */
export const RATING_TABLE: Readonly<Record<RankedMode, string>> = { classic: 'ratings', turbo: 'turbo_ratings' };

/** Step `ratings`: the accounts' rating rows of `mode`, created at `start` if missing, then locked in account-id order. */
export async function lockRatings<R extends pg.QueryResultRow>(client: Client, mode: RankedMode, accounts: readonly string[], start: number, at: number): Promise<R[]> {
  const ordered = [...accounts].sort();
  enterStep(client, 'ratings', ordered);
  for (const a of ordered) await client.query(`INSERT INTO ${RATING_TABLE[mode]}(account_id,rating,games,updated_at) VALUES($1,$2,0,$3) ON CONFLICT DO NOTHING`, [a, start, at]);
  return (await client.query<R>(`SELECT account_id, rating, games FROM ${RATING_TABLE[mode]} WHERE account_id = ANY($1::uuid[]) ORDER BY account_id FOR UPDATE`, [ordered])).rows;
}

/** Step `balances`: the balance row of (account, profile), FOR UPDATE; none without a row. `lockBalances` (pg-ledger) creates missing rows. */
export async function lockBalanceRow<R extends pg.QueryResultRow>(client: Client, accountId: string, profileId: string): Promise<R | undefined> {
  enterStep(client, 'balances', [rowKey(accountId, profileId)]);
  return (await client.query<R>('SELECT * FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [accountId, profileId])).rows[0];
}

/** The `ledger_balances` table lock, outside the row order (see `LOCK_ORDER`). */
export async function lockBalanceTable(client: Client, mode: 'ROW EXCLUSIVE' | 'EXCLUSIVE'): Promise<void> {
  await client.query(`LOCK TABLE ledger_balances IN ${mode} MODE`);
}

/** Step `progress`: the achievement progress row of (account, profile), FOR UPDATE; none without a row. */
export async function lockProgressRow<R extends pg.QueryResultRow>(client: Client, accountId: string, profileId: string): Promise<R | undefined> {
  enterStep(client, 'progress', [rowKey(accountId, profileId)]);
  return (await client.query<R>('SELECT * FROM achievement_progress WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [accountId, profileId])).rows[0];
}

/** Step `quest-state`: the quest state row of (account, profile), FOR UPDATE; none without a row. */
export async function lockQuestStateRow<R extends pg.QueryResultRow>(client: Client, accountId: string, profileId: string): Promise<R | undefined> {
  enterStep(client, 'quest-state', [rowKey(accountId, profileId)]);
  return (await client.query<R>('SELECT state FROM quest_state WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [accountId, profileId])).rows[0];
}
