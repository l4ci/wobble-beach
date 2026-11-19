import type pg from 'pg';
import type { MatchDeclaredLoadout, MatchDeclaredQuestPeriod, MatchStoredRules, VerifiedResult } from '@wobble/shared';
import { withAccountTransaction } from './pg-account-transaction';
import { commitStep, declaredCopy, joinStep, seatOf, type MatchStore, type StoredTicket } from './match-store';

type Client = Pick<pg.PoolClient, 'query'>;
interface Row {
  id: string; account_id: string; profile_id: string | null; opponent_account_id: string | null; opponent_profile_id: string | null;
  declared_loadout: MatchDeclaredLoadout; declared_quest_period: MatchDeclaredQuestPeriod;
  opponent_declared_loadout: MatchDeclaredLoadout | null; opponent_declared_quest_period: MatchDeclaredQuestPeriod | null;
  mode: StoredTicket['mode']; rules: MatchStoredRules; seed: number; initial_frame: number; version: string; status: StoredTicket['status'];
  digest0: Buffer | null; digest1: Buffer | null; pending: VerifiedResult | null; reason: StoredTicket['reason']; detail: StoredTicket['detail'];
  issued_at: string; expires_at: string; closed_at: string | null; result_json: VerifiedResult | null;
}
const rowTicket = (r: Row): StoredTicket => ({
  id: r.id, accountId: r.account_id, profileId: r.profile_id, opponentAccountId: r.opponent_account_id, opponentProfileId: r.opponent_profile_id,
  declared: { loadout: r.declared_loadout, questPeriod: r.declared_quest_period },
  opponentDeclared: r.opponent_declared_loadout && r.opponent_declared_quest_period ? { loadout: r.opponent_declared_loadout, questPeriod: r.opponent_declared_quest_period } : null,
  mode: r.mode, rules: r.rules, seed: r.seed, initialFrame: r.initial_frame, version: r.version, status: r.status, digest0: r.digest0, digest1: r.digest1,
  pending: r.pending, reason: r.reason, detail: r.detail, issuedAt: Number(r.issued_at), expiresAt: Number(r.expires_at),
  closedAt: r.closed_at === null ? null : Number(r.closed_at), result: r.result_json,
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
        const t = await load(client, id, true), seat = t ? seatOf(t, proof.accountId) : null;
        if (!t || seat === null) return { kind: 'not-found' as const };
        const step = commitStep(t, seat, input);
        if (step.act === 'write') {
          const p = step.patch;
          await client.query(
            `UPDATE match_tickets SET ${p.seat === 0 ? 'digest0' : 'digest1'}=COALESCE($2,${p.seat === 0 ? 'digest0' : 'digest1'}), status=COALESCE($3,status), reason=COALESCE($4,reason), detail=COALESCE($5::jsonb,detail), pending=COALESCE($6::jsonb,pending), closed_at=COALESCE($7,closed_at) WHERE id=$1`,
            [id, p.digest ?? null, p.status ?? null, p.reason ?? null, p.detail ? JSON.stringify(p.detail) : null, p.pending ? JSON.stringify(p.pending) : null, p.closedAt ?? null]);
          if (p.result) {
            await client.query(
              'INSERT INTO match_results(ticket_id,mode,version,winner,result,ticks,checksum,digest,verified_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
              [id, t.mode, t.version, p.result.winner, JSON.stringify(p.result), p.result.ticks, p.result.checksum, p.digest, p.closedAt ?? input.now]);
          }
        }
        return step.result;
      });
    },
    read(proof, device, id) {
      return withAccountTransaction(pool, proof, device, async client => {
        const t = await load(client, id, false);
        return t && seatOf(t, proof.accountId) !== null ? t : null;
      }, 'share');
    },
    deleteAllForAccount(accountId) { return deleteAccountMatches(pool, accountId); },
  };
}
