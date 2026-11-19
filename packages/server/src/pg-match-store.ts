import type pg from 'pg';
import type { MatchDeclaredLoadout, MatchDeclaredQuestPeriod, MatchStoredRules, VerifiedResult } from '@wobble/shared';
import { withAccountTransaction } from './pg-account-transaction';
import { DEFAULT_ENDINGS, type EndingLimits } from './match-endings';
import type { Contact } from './match-contacts';
import type { ContactsOf } from './match-endings';
import { checkpointPatch, commitStep, contactPatch, declaredCopy, joinStep, refreshStep, seatOf, statusPatch, versionStep, type MatchStore, type StoredTicket, type TicketPatch } from './match-store';

type Client = Pick<pg.PoolClient, 'query'>;
interface Row {
  id: string; account_id: string; profile_id: string | null; opponent_account_id: string | null; opponent_profile_id: string | null;
  declared_loadout: MatchDeclaredLoadout; declared_quest_period: MatchDeclaredQuestPeriod;
  opponent_declared_loadout: MatchDeclaredLoadout | null; opponent_declared_quest_period: MatchDeclaredQuestPeriod | null;
  mode: StoredTicket['mode']; rules: MatchStoredRules; seed: number; initial_frame: number; version: string; status: StoredTicket['status'];
  digest0: Buffer | null; digest1: Buffer | null; pending: VerifiedResult | null; reason: StoredTicket['reason']; detail: StoredTicket['detail'];
  issued_at: string; expires_at: string; closed_at: string | null; result_json: VerifiedResult | null;
  checkpoints: StoredTicket['checkpoints'] | null; ends: StoredTicket['ends'] | null; mutual: StoredTicket['mutual']; due_at: string | null;
  joined_at: string | null; seen: StoredTicket['seen'] | null; received: StoredTicket['received'] | null; diverged: StoredTicket['diverged']; closing: StoredTicket['closing']; evidence_at: string | null;
}
const rowTicket = (r: Row): StoredTicket => ({
  id: r.id, accountId: r.account_id, profileId: r.profile_id, opponentAccountId: r.opponent_account_id, opponentProfileId: r.opponent_profile_id,
  declared: { loadout: r.declared_loadout, questPeriod: r.declared_quest_period },
  opponentDeclared: r.opponent_declared_loadout && r.opponent_declared_quest_period ? { loadout: r.opponent_declared_loadout, questPeriod: r.opponent_declared_quest_period } : null,
  mode: r.mode, rules: r.rules, seed: r.seed, initialFrame: r.initial_frame, version: r.version, status: r.status, digest0: r.digest0, digest1: r.digest1,
  pending: r.pending, reason: r.reason, detail: r.detail, issuedAt: Number(r.issued_at), expiresAt: Number(r.expires_at),
  closedAt: r.closed_at === null ? null : Number(r.closed_at), result: r.result_json,
  checkpoints: r.checkpoints ?? [[], []], ends: r.ends ?? [null, null], mutual: r.mutual, dueAt: r.due_at === null ? null : Number(r.due_at),
  joinedAt: r.joined_at === null ? null : Number(r.joined_at), seen: r.seen ?? [null, null], received: r.received ?? [[], []], diverged: r.diverged, closing: r.closing,
  evidenceAt: r.evidence_at === null ? null : Number(r.evidence_at),
});
const SELECT = 'SELECT t.*, r.result AS result_json FROM match_tickets t LEFT JOIN match_results r ON r.ticket_id = t.id WHERE t.id = $1';
async function load(client: Client, id: string, lock: boolean): Promise<StoredTicket | null> {
  const res = await client.query<Row>(lock ? `${SELECT} FOR UPDATE OF t` : SELECT, [id]);
  return res.rows[0] ? rowTicket(res.rows[0]) : null;
}

/** Whether the account's stored collection holds a live (not tombstoned) profile document `id`. Read inside the caller's account transaction. */
async function holdsProfile(client: Client, accountId: string, id: string): Promise<boolean> {
  const res = await client.query<{ ok: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM account_collections c CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d
      WHERE c.account_id=$1 AND d->>'key'=$2 AND jsonb_typeof(d->'body') <> 'null') AS ok`, [accountId, `profile:${id}`]);
  return res.rows[0]?.ok === true;
}

export async function deleteAccountMatches(client: Client, accountId: string): Promise<void> {
  // Results go with their tickets (ON DELETE CASCADE). An explicit delete covers the tickets of which the account is only the opponent.
  await client.query('DELETE FROM match_tickets WHERE account_id=$1 OR opponent_account_id=$1', [accountId]);
}

/** Writes one step's patch to the locked ticket row (only the fields it names), and the result row of a settlement. */
async function writePatch(client: Client, t: StoredTicket, p: TicketPatch, now: number): Promise<void> {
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
/**
 * `versionStep` on the locked ticket before a request (R0 only), then the contact kept in memory merged into `seen` in memory
 * only: the caller writes it with its own step patch (`withContact`), so a transaction updates the ticket row once. A second
 * UPDATE of the same row while another seat waits on its lock deadlocks in PostgreSQL (seen in the concurrent-submit race).
 */
async function version(client: Client, t0: StoredTicket, now: number, serverVersion: string, contacts?: ContactsOf): Promise<{ t: StoredTicket; merged: TicketPatch | null }> {
  let t = t0;
  const patch = versionStep(t, now, serverVersion);
  if (patch) { await writePatch(client, t, patch, now); t = (await load(client, t.id, false))!; }
  const merged = contactPatch(t, contacts);
  return { t: merged ? { ...t, seen: merged.seen! } : t, merged };
}
/** The merged contact and a step's patch as one write; the step's own fields (its `seen` too, derived from the merged one) win. */
const withContact = (merged: TicketPatch | null, patch: TicketPatch | null): TicketPatch | null => (merged ? { ...merged, ...patch } : patch);

export function pgMatchStore(pool: pg.Pool): MatchStore {
  return {
    issue(proof, device, t, maxOpen) {
      return withAccountTransaction(pool, proof, device, async client => {
        if (t.profileId !== null && !(await holdsProfile(client, proof.accountId, t.profileId))) return { kind: 'unknown-profile' as const };
        // The account row is locked by the transaction, so concurrent issues of one account count one after the other.
        const open = await client.query<{ n: string }>("SELECT count(*) AS n FROM match_tickets WHERE account_id=$1 AND status='open' AND expires_at>$2", [proof.accountId, t.issuedAt]);
        if (Number(open.rows[0]!.n) >= maxOpen) return { kind: 'too-many' as const };
        await client.query(
          'INSERT INTO match_tickets(id,account_id,profile_id,mode,rules,seed,initial_frame,version,issued_at,expires_at,declared_loadout,declared_quest_period) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
          [t.id, proof.accountId, t.profileId, t.mode, JSON.stringify(t.rules), t.seed, t.initialFrame, t.version, t.issuedAt, t.expiresAt,
            JSON.stringify(declaredCopy(t.declared).loadout), JSON.stringify(declaredCopy(t.declared).questPeriod)]);
        return { kind: 'ok' as const, ticket: (await load(client, t.id, false))! };
      });
    },
    join(proof, device, id, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const step = joinStep(await load(client, id, true), proof.accountId, input);
        if (step.kind === 'ok') return step;
        if (step.kind === 'void-now') {
          await writePatch(client, step.ticket, versionStep(step.ticket, input.now, input.serverVersion)!, input.now);
          return { kind: 'void' as const };
        }
        if (step.kind !== 'bind') return step;
        if (input.profileId !== null && !(await holdsProfile(client, proof.accountId, input.profileId))) return { kind: 'unknown-profile' as const };
        const d = declaredCopy(input.declared);
        await client.query('UPDATE match_tickets SET opponent_account_id=$2, opponent_profile_id=$3, opponent_declared_loadout=$4, opponent_declared_quest_period=$5, joined_at=$6 WHERE id=$1 AND opponent_account_id IS NULL',
          [id, proof.accountId, input.profileId, JSON.stringify(d.loadout), JSON.stringify(d.questPeriod), input.now]);
        return { kind: 'ok' as const, ticket: (await load(client, id, false))! };
      });
    },
    commit(proof, device, id, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const locked = await load(client, id, true), seat = locked ? seatOf(locked, proof.accountId) : null;
        if (!locked || seat === null) return { kind: 'not-found' as const };
        const { t, merged } = await version(client, locked, input.now, input.serverVersion, input.contacts);
        const step = commitStep(t, seat, input);
        const write = withContact(merged, step.act === 'write' ? step.patch : null);
        if (write) await writePatch(client, t, write, input.now);
        return step.result;
      });
    },
    read(proof, device, id) {
      return withAccountTransaction(pool, proof, device, async client => {
        const t = await load(client, id, false);
        return t && seatOf(t, proof.accountId) !== null ? t : null;
      }, 'share');
    },
    status(proof, device, id, now, serverVersion, endings, contacts) {
      return withAccountTransaction(pool, proof, device, async client => {
        const locked = await load(client, id, true), seat = locked ? seatOf(locked, proof.accountId) : null;
        if (!locked || seat === null) return null;
        const { t, merged } = await version(client, locked, now, serverVersion, contacts);
        const patch = withContact(merged, statusPatch(t, seat, now, endings));
        if (!patch) return t;
        await writePatch(client, t, patch, now);
        return (await load(client, id, false))!;
      });
    },
    checkpoint(proof, device, id, input, endings) {
      return withAccountTransaction(pool, proof, device, async client => {
        const locked = await load(client, id, true), seat = locked ? seatOf(locked, proof.accountId) : null;
        if (!locked || seat === null) return { kind: 'not-found' as const };
        const { t, merged } = await version(client, locked, input.now, input.serverVersion, input.contacts);
        const step = checkpointPatch(t, seat, input, endings), patch = withContact(merged, step.patch), result = step.result;
        if (patch) await writePatch(client, t, patch, input.now);
        return result;
      });
    },
    async settleDue(now, max, serverVersion, endings = DEFAULT_ENDINGS, contacts) {
      // Tickets with a seat inside a pending account deletion are left out of the selection, so they never starve the others.
      const due = await pool.query<{ id: string }>(
        `SELECT t.id FROM match_tickets t WHERE t.status='open' AND t.due_at IS NOT NULL AND t.due_at<=$1
          AND NOT EXISTS (SELECT 1 FROM pending_account_deletions p WHERE p.account_id = t.account_id OR p.account_id = t.opponent_account_id)
          ORDER BY t.due_at LIMIT $2`, [now, max]);
      let n = 0;
      for (const { id } of due.rows) if (await settleOne(pool, id, now, serverVersion, endings, contacts)) n++;
      return n;
    },
    async recordContacts(list) {
      const handled: Contact[] = [];
      for (const c of list) if (await recordContact(pool, c)) handled.push(c);
      return handled;
    },
    deleteAllForAccount(accountId) { return deleteAccountMatches(pool, accountId); },
  };
}

/**
 * The sweep's settlement of one due ticket, without a session. Lock order as in an account transaction: both seats' account
 * rows first (shared, `SKIP LOCKED`: a row a deletion or a request holds is skipped this round, never waited for), then the
 * ticket (`SKIP LOCKED` too). A seat inside a pending account deletion is left alone: the deletion removes the ticket.
 */
async function settleOne(pool: pg.Pool, id: string, now: number, serverVersion: string, lim: EndingLimits, contacts?: ContactsOf): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const seats = await client.query<{ account_id: string; opponent_account_id: string | null }>('SELECT account_id, opponent_account_id FROM match_tickets WHERE id=$1', [id]);
    const row = seats.rows[0];
    if (!row) { await client.query('ROLLBACK'); return false; }
    const accounts = [row.account_id, row.opponent_account_id].filter((a): a is string => a !== null);
    // An account row another transaction holds (a deletion, a request) is skipped this round instead of waited for.
    const held = await client.query('SELECT id FROM accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE SKIP LOCKED', [accounts]);
    const fenced = await client.query('SELECT 1 FROM pending_account_deletions WHERE account_id = ANY($1::uuid[])', [accounts]);
    const locked = held.rowCount === accounts.length && !fenced.rowCount ? await client.query<Row>(`${SELECT} FOR UPDATE OF t SKIP LOCKED`, [id]) : null;
    const row0 = locked?.rows[0] ? rowTicket(locked.rows[0]) : null;
    const merged = row0 && row0.dueAt !== null && row0.dueAt <= now ? contactPatch(row0, contacts) : null;
    const t = row0 && merged ? { ...row0, seen: merged.seen! } : row0;
    const due = t && t.dueAt !== null && t.dueAt <= now ? refreshStep(t, now, serverVersion, lim) : null;
    const write = withContact(merged, due);
    if (t && write) await writePatch(client, t, write, now);
    await client.query('COMMIT');
    return !!due?.status;
  } catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; } finally { client.release(); }
}

/**
 * One contact into `seen`, without a session: only the ticket row is locked, with `SKIP LOCKED` (a request or the sweep
 * holding it merges the contact itself); no decision runs. Handled when stored, or when no open ticket of that id exists.
 */
async function recordContact(pool: pg.Pool, c: Contact): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const exists = await client.query('SELECT 1 FROM match_tickets WHERE id=$1', [c.ticketId]);
    const locked = exists.rowCount ? await client.query<Row>(`${SELECT} FOR UPDATE OF t SKIP LOCKED`, [c.ticketId]) : null;
    const t = locked?.rows[0] ? rowTicket(locked.rows[0]) : null;
    const merged = t ? contactPatch(t, () => [[c.accountId, c.at]]) : null;
    if (t && merged) await writePatch(client, t, merged, c.at);
    await client.query('COMMIT');
    return !exists.rowCount || !!t;
  } catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; } finally { client.release(); }
}
