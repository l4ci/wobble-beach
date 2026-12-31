import type pg from 'pg';
import { MATCH_TICKET_TTL_MS, type MatchDeclaredLoadout, type MatchDeclaredQuestPeriod, type MatchStoredRules, type VerifiedResult } from '@wobble/shared';
import { holdsProfile, withAccountTransaction, withAccountsTransaction } from './pg-account-transaction';
import { withTransaction } from './pg-transaction';
import { DEFAULT_ENDINGS, type EndingLimits } from './match-endings';
import { bookSettled, epochOpenIn, lockBalances, openedAtIn, pgPostEntries } from './pg-ledger';
import { lockBalanceTable, lockBracket, lockOwnTickets, lockSeatAccounts, lockSweptTicket, lockTicketRow, releaseStep } from './pg-locks';
import type { EconomyReader } from './economy-cutover';
import { creditQuests } from './pg-quest-ledger';
import { careerEntriesOf, careerStepOf } from './career';
import { creditProgress } from './pg-achievement-progress';
import { holdSettled, rateSettled } from './pg-rating';
import { countEnding } from './pg-ending-counts';
import { liveAccount } from './pg-read-fence';
import { budgetProfiles, budgetSince, inBudget, playMs, type BookedMatch } from './offline-budget';
import { inRunOrder, needsRunPlace, runTicketsOf, type RunRow } from './run-order';
import { ticketClosing } from './ticket-closing';
import { logRatingSkip } from './rating';
import { CloudUnavailableError } from './store';
import { admitIssue, issuedRow, startMarkStep, ticketReleaseStep, rankedIssueTicket, type IssueGuest, type IssueResult, type NewTicket, anonymousDeclared, checkpointPatch, commitStep, idleOf, logSweepSkip, sweepFault, sweepFaultCode, SWEEP_MAX_FAILURES, underLock, declaredCopy, joinStep, refreshStep, seatOf, statusPatch, versionStep, type MatchStore, type StoredTicket, type TicketPatch } from './match-store';

type Client = Pick<pg.PoolClient, 'query'>;
export interface Row {
  id: string; account_id: string | null; profile_id: string | null; opponent_account_id: string | null; ranked: boolean; opponent_profile_id: string | null;
  declared_loadout: MatchDeclaredLoadout; declared_quest_period: MatchDeclaredQuestPeriod;
  opponent_declared_loadout: MatchDeclaredLoadout | null; opponent_declared_quest_period: MatchDeclaredQuestPeriod | null;
  mode: StoredTicket['mode']; rules: MatchStoredRules; seed: number; initial_frame: number; version: string; status: StoredTicket['status'];
  digest0: Buffer | null; digest1: Buffer | null; pending: VerifiedResult | null; reason: StoredTicket['reason']; detail: StoredTicket['detail'];
  issued_at: string; expires_at: string; closed_at: string | null; result_json: VerifiedResult | null;
  checkpoints: StoredTicket['checkpoints'] | null; ends: StoredTicket['ends'] | null; mutual: StoredTicket['mutual']; due_at: string | null;
  bracket_id: string | null; event: StoredTicket['event']; career: StoredTicket['career'] | null; joined_at: string | null; seen: StoredTicket['seen'] | null; received: StoredTicket['received'] | null; diverged: StoredTicket['diverged']; closing: StoredTicket['closing']; evidence_at: string | null;
  started_at: string | null;
}
export const rowTicket = (r: Row): StoredTicket => ({
  id: r.id, accountId: r.account_id, profileId: r.profile_id, opponentAccountId: r.opponent_account_id, ranked: r.ranked, opponentProfileId: r.opponent_profile_id,
  declared: { loadout: r.declared_loadout, questPeriod: r.declared_quest_period },
  opponentDeclared: r.opponent_declared_loadout && r.opponent_declared_quest_period ? { loadout: r.opponent_declared_loadout, questPeriod: r.opponent_declared_quest_period } : null,
  mode: r.mode, rules: r.rules, seed: r.seed, initialFrame: r.initial_frame, version: r.version, status: r.status, digest0: r.digest0, digest1: r.digest1,
  pending: r.pending, reason: r.reason, detail: r.detail, issuedAt: Number(r.issued_at), expiresAt: Number(r.expires_at),
  closedAt: r.closed_at === null ? null : Number(r.closed_at), result: r.result_json,
  checkpoints: r.checkpoints ?? [[], []], ends: r.ends ?? [null, null], mutual: r.mutual, dueAt: r.due_at === null ? null : Number(r.due_at),
  joinedAt: r.joined_at === null ? null : Number(r.joined_at), seen: r.seen ?? [null, null], received: r.received ?? [[], []], diverged: r.diverged, closing: r.closing,
  evidenceAt: r.evidence_at === null ? null : Number(r.evidence_at), bracketId: r.bracket_id, event: r.event ?? null, career: r.career ?? null,
  startedAt: r.started_at === null ? null : Number(r.started_at),
});
const SELECT = 'SELECT t.*, r.result AS result_json FROM match_tickets t LEFT JOIN match_results r ON r.ticket_id = t.id WHERE t.id = $1';
const seatAccounts = (r: { account_id: string | null; opponent_account_id: string | null }): string[] =>
  [r.account_id, r.opponent_account_id].filter((a): a is string => a !== null).sort();

/**
 * Steps `seat-accounts` and `ticket` of the global lock order (`LOCK_ORDER` in pg-locks, which holds the whole order and why) for
 * every path that can settle a ticket (commit, status, checkpoint, join and the sweep's `settleOne`): the seats' account rows
 * FOR KEY SHARE in id order, then the ticket row FOR UPDATE.
 */
async function lockTicket(client: Client, id: string): Promise<boolean> {
  for (;;) {
    const seen = (await client.query<{ account_id: string | null; opponent_account_id: string | null }>('SELECT account_id, opponent_account_id FROM match_tickets WHERE id=$1', [id])).rows[0];
    if (!seen) return false;
    const accounts = seatAccounts(seen);
    await lockSeatAccounts(client, accounts, 'key-share');
    // A join may bind the opponent between the read above and the lock: the ticket lock is then given back (the savepoint
    // releases it) and the new seat's account locked first, so step `seat-accounts` never runs under the ticket lock.
    await client.query('SAVEPOINT ticket_lock');
    const held = await lockTicketRow<{ account_id: string | null; opponent_account_id: string | null }>(client, id);
    if (!held || seatAccounts(held).every(a => accounts.includes(a))) { await client.query('RELEASE SAVEPOINT ticket_lock'); return !!held; }
    await client.query('ROLLBACK TO SAVEPOINT ticket_lock');
    await client.query('RELEASE SAVEPOINT ticket_lock');
    releaseStep(client, 'ticket');
  }
}

async function load(client: Client, id: string, lock: boolean): Promise<StoredTicket | null> {
  // Lock first, read second. `SELECT … FOR UPDATE OF t` with the result join re-reads only `t` after a lock wait: a ticket a
  // concurrent transaction settled meanwhile came back `settled` with the join's old snapshot, i.e. without its result.
  // A separate statement takes a fresh snapshot once the lock is held.
  if (lock && !(await lockTicket(client, id))) return null;
  const res = await client.query<Row>(SELECT, [id]);
  return res.rows[0] ? rowTicket(res.rows[0]) : null;
}

/** Called under the ticket lock, after the caller's admission checks and before any mutation. */
async function assertNotParked(client: Client, id: string): Promise<void> {
  if ((await client.query('SELECT 1 FROM match_tickets WHERE id=$1 AND settlement_parked_at IS NOT NULL', [id])).rowCount)
    throw new CloudUnavailableError();
}

/**
 * The account's tickets among `ids`, as stored, for a podium registration (#1346): locked `FOR SHARE` in id order first, read second
 * (a separate statement, so a settlement that held the lock is seen whole, result included, as in `load`). Step `ticket` of the lock
 * order (pg-locks), under the caller's own account row (`own-account`); a local ticket has no other account. Tickets of other accounts and
 * unknown ids are absent from the answer.
 */
export async function loadOwnTickets(client: Client, accountId: string, ids: readonly string[]): Promise<StoredTicket[]> {
  await lockOwnTickets(client, ids, accountId);
  const res = await client.query<Row>(
    'SELECT t.*, r.result AS result_json FROM match_tickets t LEFT JOIN match_results r ON r.ticket_id = t.id WHERE t.id = ANY($1::text[]) AND t.account_id=$2 ORDER BY t.id', [ids, accountId]);
  return res.rows.map(rowTicket);
}

export async function deleteAccountMatches(client: Client, accountId: string): Promise<void> {
  // The purge already holds the deleted account FOR UPDATE, excluding join/settlement through lockTicket's account locks.
  // Sole-account tickets (including local two-player) and their results go; a shared ticket belongs to its remaining seat.
  await client.query(`DELETE FROM match_tickets WHERE (account_id=$1 AND (opponent_account_id IS NULL OR opponent_account_id=$1))
    OR (opponent_account_id=$1 AND account_id IS NULL)`, [accountId]);
  const anonymous = anonymousDeclared();
  await client.query(`UPDATE match_tickets SET account_id=NULL, profile_id=NULL, declared_loadout=$2, declared_quest_period=$3,
    joined_at=COALESCE(joined_at,issued_at)
    WHERE account_id=$1`, [accountId, JSON.stringify(anonymous.loadout), JSON.stringify(anonymous.questPeriod)]);
  await client.query(`UPDATE match_tickets SET opponent_account_id=NULL, opponent_profile_id=NULL,
    opponent_declared_loadout=NULL, opponent_declared_quest_period=NULL, joined_at=COALESCE(joined_at,issued_at) WHERE opponent_account_id=$1`, [accountId]);
}

/**
 * Steps to run once the transaction commits: log lines (a rolled-back settlement logs nothing, and its retry logs once) and the
 * invite reward's payout (#1703), each a transaction of its own after the settlement's.
 */
type AfterCommit = (() => void | Promise<void>)[] & { booked?: AfterBooked; isLive: EconomyReader; closing?: { id: string; at: number } };

/** Record only after the failed closing has rolled back and released its locks. Both requests and sweeps use this budget. */
async function recordClosingFailure(pool: pg.Pool, closing: { id: string; at: number }, error: unknown): Promise<void> {
  const code = sweepFaultCode(error);
  const parked = await withTransaction(pool, async client => {
    // The usual account -> ticket order also excludes an account purge. Never revive or park a concurrently closed ticket.
    if (!(await lockTicket(client, closing.id))) return false;
    const updated = await client.query<{ settlement_failures: number }>(
      `UPDATE match_tickets SET settlement_failures=settlement_failures+1, settlement_fault_code=$2,
        settlement_parked_at=CASE WHEN settlement_failures+1 >= $3 THEN $4::bigint ELSE NULL END
        WHERE id=$1 AND status='open' AND settlement_parked_at IS NULL
          AND ${liveAccount('match_tickets.account_id')} AND ${liveAccount('match_tickets.opponent_account_id')}
        RETURNING settlement_failures`,
      [closing.id, code, SWEEP_MAX_FAILURES, closing.at]);
    return updated.rows[0]?.settlement_failures === SWEEP_MAX_FAILURES;
  });
  // Only the transaction that changed the durable state emits this line. Restarts and later requests stay quiet.
  if (parked) console.error(JSON.stringify({ event: 'sweep-gave-up', ticket: closing.id, failures: SWEEP_MAX_FAILURES, code }));
}
/**
 * Runs one transaction (`run`) with its after-commit list; the steps run only when it resolved, i.e. committed, in order.
 * `booked`: the step a settlement's booking adds (`AfterBooked`).
 */
async function committed<T>(pool: pg.Pool, run: (after: AfterCommit) => Promise<T>, isLive: EconomyReader, booked?: AfterBooked): Promise<T> {
  const after: AfterCommit = Object.assign([], { booked, isLive });
  let out: T;
  try { out = await run(after); }
  catch (e) {
    if (after.closing && sweepFault(e) === 'count') {
      try { await recordClosingFailure(pool, after.closing, e); }
      catch (recordError) {
        // A broken database may also refuse the counter write. Keep the original request error, but make this gap visible.
        console.error(JSON.stringify({ event: 'settlement-failure-record-failed', ticket: after.closing.id, code: sweepFaultCode(recordError) }));
      }
    }
    throw e;
  }
  for (const step of after) await step();
  return out;
}

/**
 * Runs after a settlement that booked `accountIds` has committed (`pgReferralStore.payoutIfDue`, #1703): never inside it, since the
 * inviter holds no seat of the ticket and its account and balance rows are outside the settlement's lock order (pg-locks). A fault is logged and
 * never fails the request: the referral stays unpaid and the invitee's next booking checks it again.
 */
export type AfterBooked = (accountIds: readonly string[], at: number) => Promise<unknown>;

/**
 * Writes one step's patch to the locked ticket row (only the fields it names), and the result row of a settlement. A closing of a
 * two-seat online ticket is counted per account and per pair (#1339); a settlement also rates a ranked ticket's seats (#1331)
 * unless the counted pair is suspicious under `lim`'s rule, and books the ticket in the shadow ledger (#1343; the same rule holds
 * its gold, ranked or not, #1445), all in the same transaction, in the global lock order (`LOCK_ORDER` in pg-locks). A closing that rates nothing (void, rejected, unranked, a suspicious pair) is
 * logged after COMMIT (`after`). `idle`: the local two-player sides a commit re-simulated.
 */
async function writePatch(client: Client, after: AfterCommit, t: StoredTicket, p: TicketPatch, now: number, lim: EndingLimits, idle: readonly [boolean, boolean] | null = null): Promise<void> {
  // The caller holds the ticket row. A parked closing keeps all evidence: no presence, expiry or version write releases it.
  await assertNotParked(client, t.id);
  if (p.status) after.closing = { id: t.id, at: now };
  let openedAt: number | null = null;
  if (p.status === 'settled' && p.result) {
    // Same table lock as a balance insert: wait for an opening in flight, then keep the epoch stable for every effect.
    // No balance rows are created here, preserving fresh-profile booking and its savepoint's fault handling.
    await lockBalanceTable(client, 'ROW EXCLUSIVE');
    openedAt = await openedAtIn(client);
  }
  const closing = ticketClosing(t, p, lim, openedAt), at = p.closedAt ?? now;
  const pair = closing.ending ? await countEnding(client, t, closing.ending, at) : null;
  for (const effect of closing.effects(pair)) {
    switch (effect.kind) {
      case 'rate': await rateSettled(client, t, effect.result, at); break;
      case 'hold': await holdSettled(client, t, at); break;
      case 'write-ticket': await persistPatch(client, t, p, now); break;
      case 'log': after.push(() => logRatingSkip(t, effect.why)); break;
      case 'book': await bookSettled(client, t, effect.result, at, idle, effect.held, effect.preopen); break;
      case 'quests': await creditQuests(client, t, effect.result, at, effect.held); break;
      case 'progress': await creditProgress(client, t, effect.result, at, idle, effect.held); break;
      case 'career': await bookCareer(client, t, at, after.isLive); break;
      case 'referral': {
        const booked = after.booked;
        if (booked) after.push(() => booked(effect.accounts, at).then(() => undefined, (e: unknown) => console.error(`referral payout failed: ${e instanceof Error ? e.name : 'unknown'}`)));
        break;
      }
    }
  }
}

/**
 * The server's career step of (account, profile) (#1725, `careerStepOf`): the `careerStep` of its stored save's stats document and
 * the opponents of its verified career wins (a settled ticket seat 0 won with a finished log).
 */
export async function careerStepIn(client: Client, accountId: string, profileId: string): Promise<number> {
  const r = await client.query<{ saved: unknown; won: string[] }>(
    `SELECT (SELECT d->'body'->'careerStep' FROM account_collections c CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d
        WHERE c.account_id=$1 AND d->>'key'=$3 LIMIT 1) AS saved,
      ARRAY(${CAREER_WINS}) AS won`, [accountId, profileId, `stats:${profileId}`]);
  return careerStepOf(r.rows[0]?.saved, r.rows[0]?.won ?? []);
}
/** The opponents of (account $1, profile $2)'s verified career wins. */
const CAREER_WINS = `SELECT t.career->>'id' FROM match_tickets t JOIN match_results r ON r.ticket_id=t.id
  WHERE t.account_id=$1 AND t.profile_id=$2 AND t.career IS NOT NULL AND t.status='settled' AND r.winner=0 AND NOT (r.result ? 'ending')`;

/**
 * Books the career gold a settled career ticket closes with (#1725), in its transaction, only while the economy is live
 * (`liveEconomy`: the store's reader and an open epoch). Every verified win over the then next opponent that the profile
 * was not paid yet, the closing ticket's own included; the receipt's unique key makes a concurrent closing of the same opponent
 * insert nothing (the posting step's `skip`).
 */
async function bookCareer(client: Client, t: StoredTicket, at: number, isLive: EconomyReader): Promise<void> {
  if (!t.career || t.accountId === null || t.profileId === null || !(await isLive(() => epochOpenIn(client)))) return;
  const earned = (await client.query<{ id: string }>(`SELECT id FROM (${CAREER_WINS} AND (t.career->>'next')::boolean) AS w(id)`, [t.accountId, t.profileId])).rows.map(r => r.id);
  const paid = (await client.query<{ ticket_id: string }>("SELECT ticket_id FROM ledger_entries WHERE account_id=$1 AND profile_id=$2 AND source='career'", [t.accountId, t.profileId])).rows;
  const add = careerEntriesOf(t.accountId, t.profileId, earned, paid.map(r => r.ticket_id), at);
  if (!add.length) return;
  await lockBalances(client, [[t.accountId, t.profileId]], at);
  await pgPostEntries(client, add, at, 'skip');
}

/** The adapter's ticket/result write; closing policy lives in `ticketClosing`. */
async function persistPatch(client: Client, t: StoredTicket, p: TicketPatch, now: number): Promise<void> {
  const sets: string[] = [], values: unknown[] = [t.id];
  const put = (column: string, value: unknown, cast = ''): void => { values.push(value); sets.push(`${column}=$${values.length}${cast}`); };
  const json = (v: unknown): string | null => (v === null ? null : JSON.stringify(v));
  if (p.digest) put(p.seat === 0 ? 'digest0' : 'digest1', p.digest);
  if (p.status) {
    put('status', p.status);
    put('settlement_failures', 0);
    put('settlement_fault_code', null);
  }
  if (p.reason) put('reason', p.reason);
  if (p.detail) put('detail', json(p.detail), '::jsonb');
  if (p.pending) put('pending', json(p.pending), '::jsonb');
  if (p.closedAt !== undefined) put('closed_at', p.closedAt, '::bigint');
  if (p.checkpoints) put('checkpoints', json(p.checkpoints), '::jsonb');
  if (p.ends) put('ends', json(p.ends), '::jsonb');
  if (p.mutual !== undefined) put('mutual', json(p.mutual), '::jsonb');
  if (p.dueAt !== undefined) put('due_at', p.dueAt, '::bigint');
  if (p.joinedAt !== undefined) put('joined_at', p.joinedAt, '::bigint');
  if (p.seen) put('seen', json(p.seen), '::jsonb');
  if (p.received) put('received', json(p.received), '::jsonb');
  if (p.diverged !== undefined) put('diverged', json(p.diverged), '::jsonb');
  if (p.closing) put('closing', json(p.closing), '::jsonb');
  if (p.startedAt !== undefined) put('started_at', p.startedAt, '::bigint');
  if (p.evidenceAt !== undefined) put('evidence_at', p.evidenceAt, '::bigint');
  if (sets.length) await client.query(`UPDATE match_tickets SET ${sets.join(', ')} WHERE id=$1`, values);
  if (p.result) {
    await client.query(
      'INSERT INTO match_results(ticket_id,mode,version,winner,result,ticks,checksum,digest,verified_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [t.id, t.mode, t.version, p.result.winner, JSON.stringify(p.result), p.result.ticks, p.result.checksum, p.resultDigest ?? p.digest, p.closedAt ?? now]);
  }
}

/** `versionStep` on the locked ticket before a request (R0 only); the ticket as it stands afterwards. */
async function version(client: Client, after: AfterCommit, t: StoredTicket, now: number, serverVersion: string, lim: EndingLimits): Promise<StoredTicket> {
  const patch = versionStep(t, now, serverVersion);
  if (!patch) return t;
  await writePatch(client, after, t, patch, now, lim);
  return (await load(client, t.id, false))!;
}

/**
 * The run tickets of (account, profile) up to match `step`, but `except` (#3118). `match_tickets_profile_issued` finds the profile's
 * tickets; the matches of a run are a part of them.
 */
/**
 * The booked offline matches of (account, profile) that started at `since` or later, on either seat (#3168). The ticket's start
 * lies within its lifetime after its issue, so `issued_at` bounds the read on the two (account, profile, issued_at) indexes.
 * The caller holds the account's lock, so no other result of the account is booked meanwhile.
 */
export async function bookedIn(client: Client, accountId: string, profileId: string, since: number): Promise<BookedMatch[]> {
  const res = await client.query<{ started_at: string; rules: MatchStoredRules; ticks: number }>(BOOKED_OFFLINE_SQL, [accountId, profileId, since - MATCH_TICKET_TTL_MS, since]);
  return res.rows.map(r => ({ startedAt: Number(r.started_at), ms: playMs(r.ticks, r.rules) }));
}
const bookedSeat = (account: string, profile: string): string =>
  `SELECT t.id, t.started_at, t.rules, (r.result->>'ticks')::int AS ticks FROM match_tickets t JOIN match_results r ON r.ticket_id = t.id
    WHERE t.${account}=$1 AND t.${profile}=$2 AND t.issued_at>=$3 AND t.started_at>=$4 AND t.status='settled' AND t.mode<>'online'`;
export const BOOKED_OFFLINE_SQL = `${bookedSeat('account_id', 'profile_id')} UNION ${bookedSeat('opponent_account_id', 'opponent_profile_id')}`;

async function runsIn(client: Client, accountId: string, profileId: string | null, now: number, except = ''): Promise<RunRow[]> {
  const res = await client.query<{ id: string; rules: MatchStoredRules; status: StoredTicket['status']; started_at: string | null; expires_at: string; closed_at: string | null; winner: 0 | 1 | null; ending: VerifiedResult['ending'] | null }>(
    `SELECT t.id, jsonb_build_object('run', t.rules->'run') AS rules, t.status, t.started_at, t.expires_at, t.closed_at, r.winner, r.result->>'ending' AS ending
      FROM match_tickets t LEFT JOIN match_results r ON r.ticket_id=t.id
      WHERE t.account_id=$1 AND t.profile_id=$2 AND t.rules->'run' IS NOT NULL AND t.id<>$3
        AND (t.status='settled' OR (t.status='open' AND t.started_at IS NOT NULL AND t.expires_at>$4))`, [accountId, profileId, except, now]);
  return res.rows.map(r => ({ id: r.id, rules: r.rules, status: r.status, startedAt: r.started_at === null ? null : Number(r.started_at), expiresAt: Number(r.expires_at), closedAt: r.closed_at === null ? null : Number(r.closed_at),
    result: r.winner === null ? null : { winner: r.winner, ...(r.ending ? { ending: r.ending } : {}) } }));
}

/** Both issue paths hold their account locks before collecting admission facts and inserting one row. */
async function issueIn(client: Client, accountId: string, t: NewTicket, maxOpen: number, guest?: IssueGuest): Promise<IssueResult> {
  const profiles: readonly (readonly [string, string | null])[] = [[accountId, t.profileId], guest ? [guest.accountId, guest.profileId] : [accountId, t.localSeat?.profileId ?? null]];
  let profilesOwned = true;
  for (const [owner, id] of profiles) if (id !== null && !(await holdsProfile(client, owner, id))) profilesOwned = false;
  // FOR SHARE excludes a concurrent registration paying the bracket (FOR UPDATE); both hold the account row first.
  const bracket = t.bracketId ? await lockBracket<{ paid_at: string | null }>(client, t.bracketId, accountId, 'share') : undefined;
  const careerStep = t.career && t.profileId !== null ? await careerStepIn(client, accountId, t.profileId) : 0;
  const runs = t.rules.run ? runTicketsOf(await runsIn(client, accountId, t.profileId, t.issuedAt), t.issuedAt) : [];
  // The account lock serializes concurrent issues; only this issuer's unexpired tickets in the same cap count.
  const open = await client.query<{ n: string }>("SELECT count(*) AS n FROM match_tickets WHERE account_id=$1 AND status='open' AND expires_at>$2 AND (mode='online')=$3", [accountId, t.issuedAt, t.mode === 'online']);
  const admitted = admitIssue({ profilesOwned, bracketUnpaid: !!bracket && bracket.paid_at === null, careerStep, runs, open: Number(open.rows[0]!.n), maxOpen }, t);
  if (admitted.kind !== 'ok') return admitted;
  const row = issuedRow(accountId, t, admitted.career, guest), seat = row.opponentDeclared;
  await client.query(
    `INSERT INTO match_tickets(id,account_id,profile_id,mode,rules,seed,initial_frame,version,issued_at,expires_at,declared_loadout,declared_quest_period,ranked,
      opponent_account_id,opponent_profile_id,opponent_declared_loadout,opponent_declared_quest_period,bracket_id,event,career,joined_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
    [row.id, row.accountId, row.profileId, row.mode, JSON.stringify(row.rules), row.seed, row.initialFrame, row.version, row.issuedAt, row.expiresAt,
      JSON.stringify(row.declared.loadout), JSON.stringify(row.declared.questPeriod), row.ranked,
      row.opponentAccountId, row.opponentProfileId, seat && JSON.stringify(seat.loadout), seat && JSON.stringify(seat.questPeriod), row.bracketId,
      row.event && JSON.stringify({ kind: row.event.kind, catalogVersion: row.event.catalogVersion, weekId: row.event.weekId, eventId: row.event.eventId }),
      row.career && JSON.stringify({ id: row.career.id, next: row.career.next }), row.joinedAt]);
  return { kind: 'ok', ticket: (await load(client, t.id, false))! };
}

/** `afterBooked`: the invite reward's payout (#1703), run after each settlement that booked commits. */
export function pgMatchStore(pool: pg.Pool, isLive: EconomyReader, afterBooked?: AfterBooked): MatchStore {
  // Career gold asks the store's reader with this settlement transaction's epoch query (#1725).
  const commit = <T>(run: (after: AfterCommit) => Promise<T>): Promise<T> => committed(pool, run, isLive, afterBooked);
  return {
    issue(proof, device, t, maxOpen) {
      return withAccountTransaction(pool, proof, device, client => issueIn(client, proof.accountId, t, maxOpen));
    },
    join(proof, device, id, input0) {
      return commit(after => withAccountTransaction(pool, proof, device, async client => {
        const locked = await load(client, id, true), input = underLock(input0);
        const step = joinStep(locked, proof.accountId, input);
        if (step.kind === 'ok') return step;
        if (step.kind === 'void-now') {
          // A void (R0): it counts, but rates nothing, so the rule's thresholds are never read.
          await writePatch(client, after, step.ticket, versionStep(step.ticket, input.now, input.serverVersion)!, input.now, DEFAULT_ENDINGS);
          return { kind: 'void' as const };
        }
        if (step.kind !== 'bind') return step;
        if (input.profileId !== null && !(await holdsProfile(client, proof.accountId, input.profileId))) return { kind: 'unknown-profile' as const };
        await assertNotParked(client, id);
        const d = declaredCopy(input.declared);
        await client.query('UPDATE match_tickets SET opponent_account_id=$2, opponent_profile_id=$3, opponent_declared_loadout=$4, opponent_declared_quest_period=$5, joined_at=$6 WHERE id=$1 AND opponent_account_id IS NULL',
          [id, proof.accountId, input.profileId, JSON.stringify(d.loadout), JSON.stringify(d.questPeriod), input.now]);
        return { kind: 'ok' as const, ticket: (await load(client, id, false))! };
      }));
    },
    issueRanked(host, guest, t, joinedAt, maxOpen) {
      if (host.proof.accountId === guest.proof.accountId) return Promise.resolve({ kind: 'same-account' as const });
      return withAccountsTransaction(pool, [host, guest], client => issueIn(client, host.proof.accountId, rankedIssueTicket(t, host), maxOpen,
        { accountId: guest.proof.accountId, profileId: guest.profileId, declared: guest.declared, joinedAt }));
    },
    async playedOnline(host, guest, seed, since) {
      // A match without a ticket may have a seed beyond the column's range: as bigint it finds nothing instead of failing.
      const res = await pool.query<Row>(
        `SELECT t.*, r.result AS result_json FROM match_tickets t LEFT JOIN match_results r ON r.ticket_id = t.id
          WHERE t.opponent_account_id=$2 AND t.account_id=$1 AND t.mode='online' AND t.seed=$3::bigint AND t.issued_at>=$4 ORDER BY t.issued_at LIMIT 1`, [host, guest, seed, since]);
      return res.rows[0] ? rowTicket(res.rows[0]) : null;
    },
    voidOpen(id, now) {
      // The void line is logged after COMMIT, like every other closing (#1331).
      return commit(after => withTransaction(pool, async client => {
        // `load` locks both seat accounts before the ticket, just like a request's write.
        const t = await load(client, id, true);
        const open = !!t && t.status === 'open';
        if (open) await writePatch(client, after, t, { seat: 0, status: 'void', reason: 'interrupted', closedAt: now, dueAt: null }, now, DEFAULT_ENDINGS);
        return open;
      }));
    },
    markStarted(proof, device, id, now, serverVersion) {
      return commit(after => withAccountTransaction(pool, proof, device, async client => {
        const t = await load(client, id, true), step = startMarkStep(t, proof.accountId, now, serverVersion);
        if (t && step.patch) await writePatch(client, after, t, step.patch, now, DEFAULT_ENDINGS);
        return step.result;
      }));
    },
    release(proof, device, id, now) {
      return commit(after => withAccountTransaction(pool, proof, device, async client => {
        const t = await load(client, id, true), step = ticketReleaseStep(t, proof.accountId, now);
        if (t && step.patch) await writePatch(client, after, t, step.patch, now, DEFAULT_ENDINGS);
        return step.result;
      }));
    },
    ownsProfile(proof, device, profileId) {
      return withAccountTransaction(pool, proof, device, client => holdsProfile(client, proof.accountId, profileId), 'share');
    },
    commit(proof, device, id, input0) {
      return commit(after => withAccountTransaction(pool, proof, device, async client => {
        const locked = await load(client, id, true), seat = locked ? seatOf(locked, proof.accountId) : null, input = underLock(input0);
        if (!locked || seat === null) return { kind: 'not-found' as const };
        const t = await version(client, after, locked, input.now, input.serverVersion, input.endings);
        const plain = commitStep(t, seat, input);
        // A log arrives under its account's own lock (`withAccountTransaction`), so no other result of the run settles meanwhile.
        const placed = needsRunPlace(t, plain) ? inRunOrder(plain, t, await runsIn(client, proof.accountId, t.profileId, input.now, t.id), seat, input) : plain;
        const since = budgetSince(t.startedAt ?? t.issuedAt, input.now, input.endings), booked: BookedMatch[][] = [];
        for (const p of budgetProfiles(t, placed)) booked.push(await bookedIn(client, proof.accountId, p, since));
        const step = inBudget(placed, t, booked, input.now, input.endings);
        if (step.act === 'write') await writePatch(client, after, t, step.patch, input.now, input.endings, idleOf(input));
        return step.result;
      }));
    },
    read(proof, device, id) {
      return withAccountTransaction(pool, proof, device, async client => {
        const t = await load(client, id, false);
        return t && seatOf(t, proof.accountId) !== null ? t : null;
      }, 'share');
    },
    status(proof, device, id, now0, serverVersion, endings, clock) {
      return commit(after => withAccountTransaction(pool, proof, device, async client => {
        const locked = await load(client, id, true), seat = locked ? seatOf(locked, proof.accountId) : null, now = clock?.() ?? now0;
        if (!locked || seat === null) return null;
        const t = await version(client, after, locked, now, serverVersion, endings);
        const patch = statusPatch(t, seat, now, endings);
        if (!patch) return t;
        await writePatch(client, after, t, patch, now, endings);
        return (await load(client, id, false))!;
      }));
    },
    checkpoint(proof, device, id, input0, endings) {
      return commit(after => withAccountTransaction(pool, proof, device, async client => {
        const locked = await load(client, id, true), seat = locked ? seatOf(locked, proof.accountId) : null, input = underLock(input0);
        if (!locked || seat === null) return { kind: 'not-found' as const };
        const t = await version(client, after, locked, input.now, input.serverVersion, endings);
        const { patch, result } = checkpointPatch(t, seat, input, endings);
        if (patch) await writePatch(client, after, t, patch, input.now, endings);
        return result;
      }));
    },
    async settleDue(now, max, serverVersion, endings = DEFAULT_ENDINGS, clock) {
      // Tickets with a seat inside a pending account deletion are left out of the selection (the `settleDue` contract), so they
      // never starve the others; so are parked tickets, including after a restart. Order: `sweepOrder` of the memory twin.
      const due = await pool.query<{ id: string }>(
        `SELECT t.id FROM match_tickets t WHERE t.status='open' AND t.due_at IS NOT NULL AND t.due_at<=$1
          AND ${liveAccount('t.account_id')} AND ${liveAccount('t.opponent_account_id')}
          AND t.settlement_parked_at IS NULL
          ORDER BY t.due_at, t.id COLLATE "C" LIMIT $2`, [now, max]);
      // One ticket's failed settlement (rolled back, the ticket stays open) never stops the run unless `sweepFault` says it is not
      // the ticket's. `commit` recorded any ticket fault durably after rollback; this loop only reports the skipped attempt.
      let n = 0;
      for (const { id } of due.rows) {
        try {
          if (await commit(after => settleOne(pool, after, id, now, serverVersion, endings, clock))) n++;
        } catch (e) {
          const fault = sweepFault(e);
          if (fault === 'fail') throw e;
          logSweepSkip(id, e, fault === 'retry');
        }
      }
      return n;
    },
    deleteAllForAccount(accountId) { return deleteAccountMatches(pool, accountId); },
    careerStep(accountId, profileId) { return careerStepIn(pool, accountId, profileId); },
  };
}

/**
 * The sweep's settlement of one due ticket, without a session. The lock order of `lockTicket`: both seats' account rows first
 * (FOR SHARE, which covers the ledger's foreign keys; `SKIP LOCKED`: a row a deletion or a request holds is skipped this round,
 * never waited for), then the ticket (`SKIP LOCKED` too), then the balance rows. A seat inside a pending account deletion is
 * left alone until the deletion removes or anonymises its seat.
 */
async function settleOne(pool: pg.Pool, after: AfterCommit, id: string, now: number, serverVersion: string, lim: EndingLimits, clock?: () => number): Promise<boolean> {
  return withTransaction(pool, async client => {
    // Keep the existing sweep guarantee for faults before writePatch too (for example malformed stored evidence).
    after.closing = { id, at: now };
    const seats = await client.query<{ account_id: string | null; opponent_account_id: string | null }>('SELECT account_id, opponent_account_id FROM match_tickets WHERE id=$1', [id]);
    const row = seats.rows[0];
    if (!row) return false;
    const accounts = [...new Set([row.account_id, row.opponent_account_id].filter((a): a is string => a !== null))];
    // An account row another transaction holds (a deletion, a request) is skipped this round instead of waited for.
    const held = await lockSeatAccounts(client, accounts, 'share-skip-locked');
    const fenced = await client.query('SELECT 1 FROM pending_account_deletions WHERE account_id = ANY($1::uuid[])', [accounts]);
    const locked = held === accounts.length && !fenced.rowCount ? await lockSweptTicket<Row>(client, SELECT, id) : undefined;
    const t = locked ? rowTicket(locked) : null;
    // The time is read once the row lock is held, like every request's (design 9.8, rule 20).
    const at = clock?.() ?? now;
    const due = t && t.dueAt !== null && t.dueAt <= at ? refreshStep(t, at, serverVersion, lim) : null;
    if (t && due) await writePatch(client, after, t, due, at, lim);
    return !!due?.status;
  });
}
