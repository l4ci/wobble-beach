import type pg from 'pg';
import type { MatchDeclaredLoadout, MatchDeclaredQuestPeriod, MatchStoredRules, VerifiedResult } from '@wobble/shared';
import { withAccountTransaction, withAccountsTransaction, withAccountRowsTransaction } from './pg-account-transaction';
import { DEFAULT_ENDINGS, type EndingLimits } from './match-endings';
import { bookSettled, epochOpenIn, isConnectionFault, isLockConflict, openedAtIn } from './pg-ledger';
import { liveEconomy } from './economy-cutover';
import { creditQuests, lockBalances, pgPostEntries } from './pg-quest-ledger';
import { careerAdmission, careerEntriesOf, careerStepOf } from './career';
import { creditProgress } from './pg-achievement-progress';
import { holdSettled, rateSettled } from './pg-rating';
import { countEnding } from './pg-ending-counts';
import { liveAccount } from './pg-read-fence';
import { ticketClosing } from './ticket-closing';
import { logRatingSkip } from './rating';
import { anonymousDeclared, checkpointPatch, commitStep, idleOf, logSweepSkip, sweepFailures, underLock, declaredCopy, joinStep, refreshStep, seatOf, statusPatch, versionStep, type MatchStore, type StoredTicket, type TicketPatch } from './match-store';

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
});
const SELECT = 'SELECT t.*, r.result AS result_json FROM match_tickets t LEFT JOIN match_results r ON r.ticket_id = t.id WHERE t.id = $1';
const seatAccounts = (r: { account_id: string | null; opponent_account_id: string | null }): string[] =>
  [r.account_id, r.opponent_account_id].filter((a): a is string => a !== null).sort();

/**
 * The lock order of every path that can settle a ticket (commit, status, checkpoint, join and the sweep's `settleOne`):
 *   1. the requester's own account row (`withAccountTransaction`, FOR NO KEY UPDATE; the sweep has none),
 *   2. every seat's account row in id order, FOR KEY SHARE (the sweep: FOR SHARE SKIP LOCKED),
 *   3. the ticket row, FOR UPDATE,
 *   4. a closing of a two-seat online ticket only: the ending counts (`countEnding`, #1339), both seats' account rows in id
 *      order, then the pair's row (keyed lower id first), each locked by its upsert,
 *   5. a ranked settlement only: both seats' rating rows in account-id order, FOR UPDATE (`rateSettled`, #1331),
 *   6. the seats' ledger balance rows in (account, profile) order (`bookSettled`, again `creditQuests`),
 *   7. the seats' achievement progress rows in (account, profile) order (`creditProgress`, #1481),
 *   8. the seats' quest state rows in (account, profile) order (`creditQuests`, #1345).
 * Before the closing effects, a ROW EXCLUSIVE table lock on ledger_balances excludes the cutover for the epoch read.
 * It creates no rows and orders no seat locks; the per-seat ordering above still applies.
 * Step 2 is what the ledger's foreign keys to `accounts` take on insert. Taken after the ticket, it waited for the other seat's
 * request, which holds that account and waits for the ticket: a deadlock (#1343). KEY SHARE does not conflict with a request's
 * NO KEY UPDATE, so two seats' requests never wait on each other's account; only a deletion or a login (FOR UPDATE) makes step
 * 2 wait, and neither holds a ticket while it does.
 */
async function lockTicket(client: Client, id: string): Promise<boolean> {
  for (;;) {
    const seen = (await client.query<{ account_id: string | null; opponent_account_id: string | null }>('SELECT account_id, opponent_account_id FROM match_tickets WHERE id=$1', [id])).rows[0];
    if (!seen) return false;
    const accounts = seatAccounts(seen);
    await client.query('SELECT id FROM accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR KEY SHARE', [accounts]);
    // A join may bind the opponent between the read above and the lock: the ticket lock is then given back (the savepoint
    // releases it) and the new seat's account locked first, so step 2 never runs under the ticket lock.
    await client.query('SAVEPOINT ticket_lock');
    const held = (await client.query<{ account_id: string | null; opponent_account_id: string | null }>('SELECT account_id, opponent_account_id FROM match_tickets WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!held || seatAccounts(held).every(a => accounts.includes(a))) { await client.query('RELEASE SAVEPOINT ticket_lock'); return !!held; }
    await client.query('ROLLBACK TO SAVEPOINT ticket_lock');
    await client.query('RELEASE SAVEPOINT ticket_lock');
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

/** Whether the account's stored collection holds a live (not tombstoned) profile document `id`. Read inside the caller's account transaction. */
export async function holdsProfile(client: Client, accountId: string, id: string): Promise<boolean> {
  const res = await client.query<{ ok: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM account_collections c CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d
      WHERE c.account_id=$1 AND d->>'key'=$2 AND jsonb_typeof(d->'body') <> 'null') AS ok`, [accountId, `profile:${id}`]);
  return res.rows[0]?.ok === true;
}

/**
 * The account's tickets among `ids`, as stored, for a podium registration (#1346): locked `FOR SHARE` in id order first, read second
 * (a separate statement, so a settlement that held the lock is seen whole, result included, as in `load`). Step 3 of the lock order
 * in `lockTicket`, under the caller's own account row (step 1); a local ticket has no other account. Tickets of other accounts and
 * unknown ids are absent from the answer.
 */
export async function loadOwnTickets(client: Client, accountId: string, ids: readonly string[]): Promise<StoredTicket[]> {
  await client.query('SELECT id FROM match_tickets WHERE id = ANY($1::text[]) AND account_id=$2 ORDER BY id FOR SHARE', [ids, accountId]);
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
type AfterCommit = (() => void | Promise<void>)[] & { booked?: AfterBooked; economyLive?: boolean };
/**
 * Runs one transaction (`run`) with its after-commit list; the steps run only when it resolved, i.e. committed, in order.
 * `booked`: the step a settlement's booking adds (`AfterBooked`).
 */
async function committed<T>(run: (after: AfterCommit) => Promise<T>, booked?: AfterBooked, economyLive = false): Promise<T> {
  const after: AfterCommit = Object.assign([], { booked, economyLive }), out = await run(after);
  for (const step of after) await step();
  return out;
}

/**
 * Runs after a settlement that booked `accountIds` has committed (`pgReferralStore.payoutIfDue`, #1703): never inside it, since the
 * inviter holds no seat of the ticket and its account and balance rows are outside the lock order above. A fault is logged and
 * never fails the request: the referral stays unpaid and the invitee's next booking checks it again.
 */
export type AfterBooked = (accountIds: readonly string[], at: number) => Promise<unknown>;

/**
 * Writes one step's patch to the locked ticket row (only the fields it names), and the result row of a settlement. A closing of a
 * two-seat online ticket is counted per account and per pair (#1339); a settlement also rates a ranked ticket's seats (#1331)
 * unless the counted pair is suspicious under `lim`'s rule, and books the ticket in the shadow ledger (#1343; the same rule holds
 * its gold, ranked or not, #1445), all in the same transaction, in the lock order of `lockTicket`. A closing that rates nothing (void, rejected, unranked, a suspicious pair) is
 * logged after COMMIT (`after`). `idle`: the local two-player sides a commit re-simulated.
 */
async function writePatch(client: Client, after: AfterCommit, t: StoredTicket, p: TicketPatch, now: number, lim: EndingLimits, idle: readonly [boolean, boolean] | null = null): Promise<void> {
  let openedAt: number | null = null;
  if (p.status === 'settled' && p.result) {
    // Same table lock as a balance insert: wait for an opening in flight, then keep the epoch stable for every effect.
    // No balance rows are created here, preserving fresh-profile booking and its savepoint's fault handling.
    await client.query('LOCK TABLE ledger_balances IN ROW EXCLUSIVE MODE');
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
      case 'book':
        await bookSettled(client, t, effect.result, at, idle, effect.held, effect.preopen);
        if (after.booked) {
          const booked = after.booked, accounts = [...new Set([t.accountId, t.opponentAccountId].filter((a): a is string => a !== null))];
          after.push(() => booked(accounts, at).then(() => undefined, (e: unknown) => console.error(`referral payout failed: ${e instanceof Error ? e.name : 'unknown'}`)));
        }
        break;
      case 'quests': await creditQuests(client, t, effect.result, at, effect.held); break;
      case 'progress': await creditProgress(client, t, effect.result, at, idle, effect.held); break;
      case 'career': await bookCareer(client, t, at, after.economyLive); break;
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
 * (`liveEconomy`: the switch `after.economyLive` and an open epoch). Every verified win over the then next opponent that the profile
 * was not paid yet, the closing ticket's own included; the receipt's unique key makes a concurrent closing of the same opponent
 * insert nothing (the posting step's `skip`).
 */
async function bookCareer(client: Client, t: StoredTicket, at: number, economyLive: boolean | undefined): Promise<void> {
  if (!t.career || t.accountId === null || t.profileId === null || !(await liveEconomy(economyLive, () => epochOpenIn(client)))) return;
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
  if (p.status) put('status', p.status);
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

/** `afterBooked`: the invite reward's payout (#1703), run after each settlement that booked commits. */
export function pgMatchStore(pool: pg.Pool, afterBooked?: AfterBooked, economy: { economyLive?: boolean } = {}): MatchStore {
  const failures = sweepFailures();
  // Every settlement's transaction knows the economy switch: career gold is booked only while it is on (#1725).
  const commit = <T>(run: (after: AfterCommit) => Promise<T>): Promise<T> => committed(run, afterBooked, economy.economyLive === true);
  return {
    issue(proof, device, t, maxOpen) {
      return withAccountTransaction(pool, proof, device, async client => {
        for (const profile of [t.profileId, t.localSeat?.profileId ?? null]) if (profile !== null && !(await holdsProfile(client, proof.accountId, profile))) return { kind: 'unknown-profile' as const };
        // A tournament ticket names an unpaid bracket of this account (#1497); the row is read FOR SHARE, so a registration paying it
        // (FOR UPDATE, `pgTournamentStore`) and this issue never interleave. Both already hold the account row.
        // Checked before the open-ticket cap, as the memory store does: a bad bracket reads the same at any count.
        if (t.bracketId) {
          const bracket = await client.query<{ paid_at: string | null }>('SELECT paid_at FROM tournament_brackets WHERE id=$1 AND account_id=$2 FOR SHARE', [t.bracketId, proof.accountId]);
          if (t.mode !== 'tournament' || !bracket.rows[0] || bracket.rows[0].paid_at !== null) return { kind: 'unknown-bracket' as const };
        }
        // A career ticket (#1725): the opponent must be the profile's next one or a beaten one.
        let career: StoredTicket['career'] = null;
        if (t.career) {
          const admitted = careerAdmission(t.career, t.profileId === null ? 0 : await careerStepIn(client, proof.accountId, t.profileId));
          if (admitted.kind !== 'ok') return admitted;
          career = admitted.career;
        }
        // The account row is locked by the transaction, so concurrent issues of one account count one after the other.
        // Local and online tickets have separate caps (`sameCap`).
        const open = await client.query<{ n: string }>("SELECT count(*) AS n FROM match_tickets WHERE account_id=$1 AND status='open' AND expires_at>$2 AND (mode='online')=$3", [proof.accountId, t.issuedAt, t.mode === 'online']);
        if (Number(open.rows[0]!.n) >= maxOpen) return { kind: 'too-many' as const };
        // A local second seat is a second profile of this same account (migration 031): the opponent columns hold it.
        const seat = t.localSeat ? declaredCopy(t.localSeat.declared) : null;
        await client.query(
          `INSERT INTO match_tickets(id,account_id,profile_id,mode,rules,seed,initial_frame,version,issued_at,expires_at,declared_loadout,declared_quest_period,ranked,
            opponent_account_id,opponent_profile_id,opponent_declared_loadout,opponent_declared_quest_period,bracket_id,event,career) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
          [t.id, proof.accountId, t.profileId, t.mode, JSON.stringify(t.rules), t.seed, t.initialFrame, t.version, t.issuedAt, t.expiresAt,
            JSON.stringify(declaredCopy(t.declared).loadout), JSON.stringify(declaredCopy(t.declared).questPeriod), t.ranked,
            seat ? proof.accountId : null, t.localSeat?.profileId ?? null, seat && JSON.stringify(seat.loadout), seat && JSON.stringify(seat.questPeriod), t.bracketId ?? null,
            t.event ? JSON.stringify({ kind: t.event.kind, catalogVersion: t.event.catalogVersion, weekId: t.event.weekId, eventId: t.event.eventId }) : null,
            career && JSON.stringify({ id: career.id, next: career.next })]);
        return { kind: 'ok' as const, ticket: (await load(client, t.id, false))! };
      });
    },
    join(proof, device, id, input) {
      return commit(after => withAccountTransaction(pool, proof, device, async client => {
        const step = joinStep(await load(client, id, true), proof.accountId, input);
        if (step.kind === 'ok') return step;
        if (step.kind === 'void-now') {
          // A void (R0): it counts, but rates nothing, so the rule's thresholds are never read.
          await writePatch(client, after, step.ticket, versionStep(step.ticket, input.now, input.serverVersion)!, input.now, DEFAULT_ENDINGS);
          return { kind: 'void' as const };
        }
        if (step.kind !== 'bind') return step;
        if (input.profileId !== null && !(await holdsProfile(client, proof.accountId, input.profileId))) return { kind: 'unknown-profile' as const };
        const d = declaredCopy(input.declared);
        await client.query('UPDATE match_tickets SET opponent_account_id=$2, opponent_profile_id=$3, opponent_declared_loadout=$4, opponent_declared_quest_period=$5, joined_at=$6 WHERE id=$1 AND opponent_account_id IS NULL',
          [id, proof.accountId, input.profileId, JSON.stringify(d.loadout), JSON.stringify(d.questPeriod), input.now]);
        return { kind: 'ok' as const, ticket: (await load(client, id, false))! };
      }));
    },
    issueRanked(host, guest, t, joinedAt, maxOpen) {
      if (host.proof.accountId === guest.proof.accountId) return Promise.resolve({ kind: 'same-account' as const });
      return withAccountsTransaction(pool, [host, guest], async client => {
        for (const seat of [host, guest]) if (seat.profileId !== null && !(await holdsProfile(client, seat.proof.accountId, seat.profileId))) return { kind: 'unknown-profile' as const };
        const open = await client.query<{ n: string }>("SELECT count(*) AS n FROM match_tickets WHERE account_id=$1 AND status='open' AND expires_at>$2 AND (mode='online')=$3", [host.proof.accountId, t.issuedAt, t.mode === 'online']);
        if (Number(open.rows[0]!.n) >= maxOpen) return { kind: 'too-many' as const };
        const h = declaredCopy(host.declared), g = declaredCopy(guest.declared);
        await client.query(
          `INSERT INTO match_tickets(id,account_id,profile_id,mode,rules,seed,initial_frame,version,issued_at,expires_at,declared_loadout,declared_quest_period,ranked,
            opponent_account_id,opponent_profile_id,opponent_declared_loadout,opponent_declared_quest_period,joined_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true,$13,$14,$15,$16,$17)`,
          [t.id, host.proof.accountId, host.profileId, t.mode, JSON.stringify(t.rules), t.seed, t.initialFrame, t.version, t.issuedAt, t.expiresAt,
            JSON.stringify(h.loadout), JSON.stringify(h.questPeriod), guest.proof.accountId, guest.profileId, JSON.stringify(g.loadout), JSON.stringify(g.questPeriod), joinedAt]);
        return { kind: 'ok' as const, ticket: (await load(client, t.id, false))! };
      });
    },
    voidOpen(id, now) {
      // The void line is logged after COMMIT, like every other closing (#1331).
      return commit(after => withAccountRowsTransaction(pool, async client => {
        // `load` locks both seat accounts before the ticket, just like a request's write.
        const t = await load(client, id, true);
        const open = !!t && t.status === 'open';
        if (open) await writePatch(client, after, t, { seat: 0, status: 'void', reason: 'interrupted', closedAt: now, dueAt: null }, now, DEFAULT_ENDINGS);
        return open;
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
        const step = commitStep(t, seat, input);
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
      // Tickets with a seat inside a pending account deletion are left out of the selection, so they never starve the others;
      // so are the tickets the sweep gave up (`sweepFailures`).
      const due = await pool.query<{ id: string }>(
        `SELECT t.id FROM match_tickets t WHERE t.status='open' AND t.due_at IS NOT NULL AND t.due_at<=$1
          AND ${liveAccount('t.account_id')} AND ${liveAccount('t.opponent_account_id')}
          AND t.id <> ALL($3::text[])
          ORDER BY t.due_at LIMIT $2`, [now, max, failures.givenUp()]);
      // One ticket's failed settlement (rolled back, the ticket stays open) never stops the run: it is logged and the run goes
      // on. A lock conflict (`isLockConflict`, a 57014 included) is retried by a later run or request. A connection or shutdown
      // fault (`isConnectionFault`) is not the ticket's: it fails the run, which the caller logs once. Every other error is the
      // ticket's, whatever its class: logged and counted, and the ticket is given up after `SWEEP_MAX_FAILURES` of them, so an
      // unknown error on the oldest due ticket never holds back the tickets due after it.
      let n = 0;
      for (const { id } of due.rows) {
        try {
          if (await commit(after => settleOne(pool, after, id, now, serverVersion, endings, clock))) { n++; failures.settled(id); }
        } catch (e) {
          if (isLockConflict(e)) { logSweepSkip(id, e, true); continue; }
          if (isConnectionFault(e)) throw e;
          logSweepSkip(id, e, false);
          failures.failed(id);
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
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const seats = await client.query<{ account_id: string | null; opponent_account_id: string | null }>('SELECT account_id, opponent_account_id FROM match_tickets WHERE id=$1', [id]);
    const row = seats.rows[0];
    if (!row) { await client.query('ROLLBACK'); return false; }
    const accounts = [...new Set([row.account_id, row.opponent_account_id].filter((a): a is string => a !== null))];
    // An account row another transaction holds (a deletion, a request) is skipped this round instead of waited for.
    const held = await client.query('SELECT id FROM accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE SKIP LOCKED', [accounts]);
    const fenced = await client.query('SELECT 1 FROM pending_account_deletions WHERE account_id = ANY($1::uuid[])', [accounts]);
    const locked = held.rowCount === accounts.length && !fenced.rowCount ? await client.query<Row>(`${SELECT} FOR UPDATE OF t SKIP LOCKED`, [id]) : null;
    const t = locked?.rows[0] ? rowTicket(locked.rows[0]) : null;
    // The time is read once the row lock is held, like every request's (design 9.8, rule 20).
    const at = clock?.() ?? now;
    const due = t && t.dueAt !== null && t.dueAt <= at ? refreshStep(t, at, serverVersion, lim) : null;
    if (t && due) await writePatch(client, after, t, due, at, lim);
    await client.query('COMMIT');
    return !!due?.status;
  } catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; } finally { client.release(); }
}
