import type pg from 'pg';
import type { VerifiedResult } from '@wobble/shared';
import { advanceProgress, before, breaksStreak, progressSeats, statsOf, type AchievementBaseline, type ProgressRow, type TicketGap, type TicketKey } from './achievement-progress';
import { startMarkSince } from './db';
import { accountClaims, type AccountClaims, type ProfileFacts } from './achievement-claims';
import { PAID_ROW_SQL } from './ledger';
import { defaultLedgerError } from './pg-ledger';
import { lockProgressRow } from './pg-locks';
import { isLockConflict } from './store-faults';
import type { StoredTicket } from './match-store';
import type { HeldSeats } from './ending-counts';

type Client = Pick<pg.PoolClient, 'query'>;
/** The stored columns of an `achievement_progress` row, as `progressRowOf` reads them. */
export interface ProgressColumns {
  counters: unknown; counted_through: string | null; counted_through_id: string | null;
  baseline_stats: unknown; baseline_inventory: unknown; baseline_claims: Record<string, number> | null; baseline_at: string | null;
}

type Row = ProgressColumns;
/** A stored row as baseline and counters; none (a missing row, all columns null) reads as both halves empty. */
export const progressRowOf = (r: ProgressColumns | undefined): ProgressRow => ({
  progress: r && r.counted_through !== null ? { counters: statsOf(r.counters), through: { at: Number(r.counted_through), id: r.counted_through_id ?? '' } } : null,
  baseline: r && r.baseline_at !== null ? {
    stats: statsOf(r.baseline_stats), at: Number(r.baseline_at), claims: { ...(r.baseline_claims ?? {}) },
    inventory: Array.isArray(r.baseline_inventory) ? r.baseline_inventory.filter((x): x is string => typeof x === 'string') : [],
  } : null,
});

/** The progress row of (account, profile), locked when `lock` (step `progress`, `lockProgressRow`); none reads as both halves empty. */
export async function readProgress(client: Client, accountId: string, profileId: string, lock = false): Promise<ProgressRow> {
  const r = lock ? await lockProgressRow<Row>(client, accountId, profileId)
    : (await client.query<Row>('SELECT * FROM achievement_progress WHERE account_id=$1 AND profile_id=$2', [accountId, profileId])).rows[0];
  return progressRowOf(r);
}

/** The items the ledger booked as purchases of (account, profile). */
export async function purchased(client: Client, accountId: string, profileId: string): Promise<string[]> {
  const r = await client.query<{ item_id: string }>("SELECT item_id FROM ledger_entries WHERE account_id=$1 AND profile_id=$2 AND source='purchase' AND item_id IS NOT NULL", [accountId, profileId]);
  return r.rows.map(x => x.item_id);
}

/** `accountClaims` of the account: its booked claims and the baselines frozen at the cutover, over all its profiles. */
export async function accountClaimsIn(client: Client, accountId: string): Promise<AccountClaims> {
  const booked = await client.query<{ ticket_id: string; gold: number }>("SELECT ticket_id, gold FROM ledger_entries WHERE account_id=$1 AND source='achievement'", [accountId]);
  const frozen = await client.query<{ claims: Record<string, number> | null; stats: unknown }>('SELECT baseline_claims AS claims, baseline_stats AS stats FROM achievement_progress WHERE account_id=$1 AND baseline_at IS NOT NULL', [accountId]);
  return accountClaims(booked.rows.map(r => ({ ticketId: r.ticket_id, gold: Number(r.gold) })), frozen.rows.map(r => ({ claims: r.claims ?? {}, stats: statsOf(r.stats) })));
}

/**
 * The facts a claim of (account, profile) is decided on (#2937). `rematch` follows `countsInScore`: settled online tickets with
 * both seats set. `goldearned` leaves the opening out, which is a number the game sent, and its own payments.
 */
export async function profileFacts(client: Client, accountId: string, profileId: string): Promise<ProfileFacts> {
  const found = (await client.query<{ tours: number; goldearned: string; invites: number; rematch: boolean }>(
    `SELECT (SELECT count(*)::int FROM tournament_brackets WHERE account_id=$1 AND paid_profile_id=$2) AS tours,
            (SELECT COALESCE(sum(gold), 0) FROM ledger_entries WHERE account_id=$1 AND profile_id=$2 AND gold > 0 AND ${PAID_ROW_SQL}
               AND (ticket_id IS NULL OR ticket_id NOT LIKE 'achievement:goldearned:%')) AS goldearned,
            (SELECT count(*)::int FROM referrals WHERE inviter_account_id=$1) AS invites,
            EXISTS (SELECT 1 FROM (
              SELECT opponent_account_id AS other FROM match_tickets WHERE account_id=$1 AND mode='online' AND status='settled' AND rules->'moves' IS NULL AND opponent_account_id IS NOT NULL
              UNION ALL
              SELECT account_id FROM match_tickets WHERE opponent_account_id=$1 AND mode='online' AND status='settled' AND rules->'moves' IS NULL AND account_id IS NOT NULL
            ) played GROUP BY other HAVING count(*) > 1) AS rematch`, [accountId, profileId])).rows[0]!;
  return {
    row: await readProgress(client, accountId, profileId), claims: await accountClaimsIn(client, accountId),
    found: { tours: found.tours, goldearned: Number(found.goldearned), invites: found.invites, rematch: found.rematch ? 1 : 0 },
  };
}

/**
 * The profile's tickets on either seat strictly between `from` and `to` in issue order (issue time, then id under the "C"
 * collation, the order `before` uses): the streak gap (`breaksStreak`).
 */
async function gapTickets(client: Client, accountId: string, profileId: string, from: TicketKey, to: TicketKey): Promise<TicketGap[]> {
  const r = await client.query<Pick<TicketGap, 'id' | 'status' | 'reason' | 'mode' | 'playtest'> & { issued_at: string; started_at: string | null }>(
    `SELECT id, issued_at, status, reason, mode, started_at, ((rules->'moves' IS NOT NULL AND rules->'team' IS NULL) OR rules->'run' IS NOT NULL) AS playtest FROM match_tickets
      WHERE ((account_id=$1 AND profile_id=$2) OR (opponent_account_id=$1 AND opponent_profile_id=$2))
        AND issued_at BETWEEN $3 AND $5 AND (issued_at, id COLLATE "C") > ($3, $4::text COLLATE "C") AND (issued_at, id COLLATE "C") < ($5, $6::text COLLATE "C")`,
    [accountId, profileId, from.at, from.id, to.at, to.id]);
  return r.rows.map(x => ({ id: x.id, issuedAt: Number(x.issued_at), status: x.status, reason: x.reason, mode: x.mode, playtest: x.playtest, startedAt: x.started_at === null ? null : Number(x.started_at) }));
}

/**
 * Counts the seats of a ticket this transaction settles with `result` (#1481), after its ledger booking and under
 * the same locks: (1)-(6) as `lockTicket`, then (7) the seats' `achievement_progress` rows in (account, profile) order, created
 * if missing and locked. Under its own savepoint: a fault is reported and rolled back, the ticket, its booking and its quests
 * still commit (shadow). A lock conflict or a statement timeout fails the whole transaction, as in `bookSettled`, so the ticket
 * stays open and its retry counts once. A seat in `held` (`heldSeats`) is skipped: it gains no progress from the match (#1496).
 */
export async function creditProgress(client: Client, t: StoredTicket, result: VerifiedResult, at: number, idle: readonly [boolean, boolean] | null, held: HeldSeats | null = null, onError: (e: unknown) => void = defaultLedgerError): Promise<void> {
  const seats = progressSeats(t, held).sort(([a1, p1], [a2, p2]) => a1.localeCompare(a2) || p1.localeCompare(p2));
  if (!seats.length) return;
  await client.query('SAVEPOINT achievement_progress');
  try {
    const since = await startMarkSince(client);
    for (const [a, p, side] of seats) {
      await client.query('INSERT INTO achievement_progress(account_id,profile_id,updated_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [a, p, at]);
      const prior = (await readProgress(client, a, p, true)).progress, key = { at: t.issuedAt, id: t.id };
      const gaps = prior?.through && before(prior.through, key) ? await gapTickets(client, a, p, prior.through, key) : [];
      const after = advanceProgress(prior, t, side, result, idle, breaksStreak(prior, t, gaps, since));
      if (!after || after === prior) continue;
      await client.query('UPDATE achievement_progress SET counters=$3::jsonb, counted_through=$4, counted_through_id=$5, updated_at=$6 WHERE account_id=$1 AND profile_id=$2',
        [a, p, JSON.stringify(after.counters), after.through!.at, after.through!.id, at]);
    }
    // A row made for a seat that counted nothing (no settlement) and holds no baseline is not kept.
    await client.query('DELETE FROM achievement_progress WHERE (account_id, profile_id) IN (SELECT * FROM unnest($1::uuid[], $2::text[])) AND counters IS NULL AND baseline_at IS NULL',
      [seats.map(s => s[0]), seats.map(s => s[1])]);
    await client.query('RELEASE SAVEPOINT achievement_progress');
  } catch (e) {
    await client.query('ROLLBACK TO SAVEPOINT achievement_progress');
    await client.query('RELEASE SAVEPOINT achievement_progress');
    if (isLockConflict(e)) throw e;
    onError(e);
  }
}

/**
 * The cutover's step for one profile (#1347): stores `baseline` once and resets the counters, in one statement (it takes the
 * row lock, so a settlement of the profile counts either before the freeze, reset, or after it, on top). False when a baseline
 * exists. The cutover calls it for every live profile of every account, from the documents stored at that moment (`baselineOf`).
 */
export async function freezeBaseline(client: Client, accountId: string, profileId: string, b: AchievementBaseline): Promise<boolean> {
  const r = await client.query(
    `INSERT INTO achievement_progress(account_id,profile_id,counters,counted_through,baseline_stats,baseline_inventory,baseline_claims,baseline_at,updated_at)
      VALUES($1,$2,NULL,NULL,$3::jsonb,$4::jsonb,$5::jsonb,$6,$6)
     ON CONFLICT (account_id,profile_id) DO UPDATE SET counters=NULL, counted_through=NULL, counted_through_id=NULL, baseline_stats=EXCLUDED.baseline_stats,
      baseline_inventory=EXCLUDED.baseline_inventory, baseline_claims=EXCLUDED.baseline_claims, baseline_at=EXCLUDED.baseline_at, updated_at=EXCLUDED.updated_at
      WHERE achievement_progress.baseline_at IS NULL`,
    [accountId, profileId, JSON.stringify(b.stats), JSON.stringify(b.inventory), JSON.stringify(b.claims), b.at]);
  return r.rowCount === 1;
}

/** The account's progress rows; called inside the account-deletion purge (the rows also cascade with the account row). */
export async function deleteAccountProgress(client: Client, accountId: string): Promise<void> {
  await client.query('DELETE FROM achievement_progress WHERE account_id=$1', [accountId]);
}
