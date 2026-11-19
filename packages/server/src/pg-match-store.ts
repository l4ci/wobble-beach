import type pg from 'pg';
import type { MatchDeclaredLoadout, MatchDeclaredQuestPeriod, MatchStoredRules, VerifiedResult } from '@wobble/shared';
import { withAccountTransaction } from './pg-account-transaction';
import { DEFAULT_ENDINGS, type EndingLimits } from './match-endings';
import { checkpointPatch, commitStep, declaredCopy, dueStep, joinStep, seatOf, type MatchStore, type StoredTicket, type TicketPatch } from './match-store';

type Client = Pick<pg.PoolClient, 'query'>;
interface Row {
  id: string; account_id: string; profile_id: string | null; opponent_account_id: string | null; opponent_profile_id: string | null;
  declared_loadout: MatchDeclaredLoadout; declared_quest_period: MatchDeclaredQuestPeriod;
  opponent_declared_loadout: MatchDeclaredLoadout | null; opponent_declared_quest_period: MatchDeclaredQuestPeriod | null;
  mode: StoredTicket['mode']; rules: MatchStoredRules; seed: number; initial_frame: number; version: string; status: StoredTicket['status'];
  digest0: Buffer | null; digest1: Buffer | null; pending: VerifiedResult | null; reason: StoredTicket['reason']; detail: StoredTicket['detail'];
  issued_at: string; expires_at: string; closed_at: string | null; result_json: VerifiedResult | null;
  checkpoints: StoredTicket['checkpoints'] | null; ends: StoredTicket['ends'] | null; due_at: string | null;
}
const rowTicket = (r: Row): StoredTicket => ({
  id: r.id, accountId: r.account_id, profileId: r.profile_id, opponentAccountId: r.opponent_account_id, opponentProfileId: r.opponent_profile_id,
  declared: { loadout: r.declared_loadout, questPeriod: r.declared_quest_period },
  opponentDeclared: r.opponent_declared_loadout && r.opponent_declared_quest_period ? { loadout: r.opponent_declared_loadout, questPeriod: r.opponent_declared_quest_period } : null,
  mode: r.mode, rules: r.rules, seed: r.seed, initialFrame: r.initial_frame, version: r.version, status: r.status, digest0: r.digest0, digest1: r.digest1,
  pending: r.pending, reason: r.reason, detail: r.detail, issuedAt: Number(r.issued_at), expiresAt: Number(r.expires_at),
  closedAt: r.closed_at === null ? null : Number(r.closed_at), result: r.result_json,
  checkpoints: r.checkpoints ?? [null, null], ends: r.ends ?? [null, null], dueAt: r.due_at === null ? null : Number(r.due_at),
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

/** Writes one step's patch to the locked ticket row, and the result row of a settlement. */
async function writePatch(client: Client, t: StoredTicket, p: TicketPatch, now: number): Promise<void> {
  const col = p.seat === 0 ? 'digest0' : 'digest1';
  await client.query(
    `UPDATE match_tickets SET ${col}=COALESCE($2,${col}), status=COALESCE($3,status), reason=COALESCE($4,reason), detail=COALESCE($5::jsonb,detail), pending=COALESCE($6::jsonb,pending),
      closed_at=COALESCE($7,closed_at), checkpoints=COALESCE($8::jsonb,checkpoints), ends=COALESCE($9::jsonb,ends), due_at=CASE WHEN $10 THEN $11::bigint ELSE due_at END WHERE id=$1`,
    [t.id, p.digest ?? null, p.status ?? null, p.reason ?? null, p.detail ? JSON.stringify(p.detail) : null, p.pending ? JSON.stringify(p.pending) : null, p.closedAt ?? null,
      p.checkpoints ? JSON.stringify(p.checkpoints) : null, p.ends ? JSON.stringify(p.ends) : null, p.dueAt !== undefined, p.dueAt ?? null]);
  if (p.result) {
    await client.query(
      'INSERT INTO match_results(ticket_id,mode,version,winner,result,ticks,checksum,digest,verified_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [t.id, t.mode, t.version, p.result.winner, JSON.stringify(p.result), p.result.ticks, p.result.checksum, p.resultDigest ?? p.digest, p.closedAt ?? now]);
  }
}
/** Decides the locked ticket when its deadline passed; the ticket as it stands afterwards. */
async function settleIfDue(client: Client, t: StoredTicket, now: number, endings: EndingLimits): Promise<StoredTicket> {
  const due = dueStep(t, now, endings);
  if (!due) return t;
  await writePatch(client, t, due, now);
  return (await load(client, t.id, false))!;
}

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
          await client.query("UPDATE match_tickets SET status='void', reason='version', closed_at=$2 WHERE id=$1 AND status='open'", [id, input.now]);
          return { kind: 'void' as const };
        }
        if (step.kind !== 'bind') return step;
        if (input.profileId !== null && !(await holdsProfile(client, proof.accountId, input.profileId))) return { kind: 'unknown-profile' as const };
        const d = declaredCopy(input.declared);
        await client.query('UPDATE match_tickets SET opponent_account_id=$2, opponent_profile_id=$3, opponent_declared_loadout=$4, opponent_declared_quest_period=$5 WHERE id=$1 AND opponent_account_id IS NULL',
          [id, proof.accountId, input.profileId, JSON.stringify(d.loadout), JSON.stringify(d.questPeriod)]);
        return { kind: 'ok' as const, ticket: (await load(client, id, false))! };
      });
    },
    commit(proof, device, id, input) {
      return withAccountTransaction(pool, proof, device, async client => {
        const locked = await load(client, id, true), seat = locked ? seatOf(locked, proof.accountId) : null;
        if (!locked || seat === null) return { kind: 'not-found' as const };
        const t = await settleIfDue(client, locked, input.now, input.endings);
        const step = commitStep(t, seat, input);
        if (step.act === 'write') await writePatch(client, t, step.patch, input.now);
        return step.result;
      });
    },
    read(proof, device, id) {
      return withAccountTransaction(pool, proof, device, async client => {
        const t = await load(client, id, false);
        return t && seatOf(t, proof.accountId) !== null ? t : null;
      }, 'share');
    },
    status(proof, device, id, now, endings) {
      return withAccountTransaction(pool, proof, device, async client => {
        const t = await load(client, id, true);
        if (!t || seatOf(t, proof.accountId) === null) return null;
        return settleIfDue(client, t, now, endings);
      });
    },
    checkpoint(proof, device, id, input, endings) {
      return withAccountTransaction(pool, proof, device, async client => {
        const locked = await load(client, id, true), seat = locked ? seatOf(locked, proof.accountId) : null;
        if (!locked || seat === null) return { kind: 'not-found' as const };
        const t = await settleIfDue(client, locked, input.now, endings);
        const { patch, result } = checkpointPatch(t, seat, input, endings);
        if (patch) await writePatch(client, t, patch, input.now);
        return result;
      });
    },
    async settleDue(now, max, endings = DEFAULT_ENDINGS) {
      const due = await pool.query<{ id: string }>("SELECT id FROM match_tickets WHERE status='open' AND due_at IS NOT NULL AND due_at<=$1 ORDER BY due_at LIMIT $2", [now, max]);
      let n = 0;
      for (const { id } of due.rows) if (await settleOne(pool, id, now, endings)) n++;
      return n;
    },
    deleteAllForAccount(accountId) { return deleteAccountMatches(pool, accountId); },
  };
}

/**
 * The sweep's settlement of one due ticket, without a session. Lock order as in an account transaction: both seats' account
 * rows first (shared, so an account deletion waits or wins), then the ticket. A seat inside a pending account deletion is
 * left alone: the deletion removes the ticket. A row another transaction holds is skipped this round.
 */
async function settleOne(pool: pg.Pool, id: string, now: number, endings: EndingLimits): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const seats = await client.query<{ account_id: string; opponent_account_id: string | null }>('SELECT account_id, opponent_account_id FROM match_tickets WHERE id=$1', [id]);
    const row = seats.rows[0];
    if (!row) { await client.query('ROLLBACK'); return false; }
    const accounts = [row.account_id, row.opponent_account_id].filter((a): a is string => a !== null);
    await client.query('SELECT id FROM accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE', [accounts]);
    const fenced = await client.query('SELECT 1 FROM pending_account_deletions WHERE account_id = ANY($1::uuid[])', [accounts]);
    const locked = await client.query<Row>(`${SELECT} FOR UPDATE OF t SKIP LOCKED`, [id]);
    const t = fenced.rowCount ? null : locked.rows[0] ? rowTicket(locked.rows[0]) : null;
    const due = t ? dueStep(t, now, endings) : null;
    if (t && due) await writePatch(client, t, due, now);
    await client.query('COMMIT');
    return due !== null;
  } catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; } finally { client.release(); }
}
