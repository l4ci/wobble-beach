import type pg from 'pg';
import type { PlaytestVoteMessage } from '@wobble/shared/protocol';
import { withTransaction } from './pg-transaction';
import { isEmptyVote, PLAYTEST_MAX_ROWS, playtestCutoff, type PlaytestStore } from './playtest-store';

interface Row { device: PlaytestVoteMessage['device']; mode: PlaytestVoteMessage['mode']; crouch: 'up' | 'down' | null; spike: 'up' | 'down' | null; dive: 'up' | 'down' | null; comment: string; at: Date }

export function pgPlaytestStore(pool: pg.Pool, maxRows = PLAYTEST_MAX_ROWS): PlaytestStore {
  return {
    async save(vote, now) {
      if (isEmptyVote(vote)) { await pool.query('DELETE FROM playtest_votes WHERE id=$1', [vote.id]); return true; }
      const values = [vote.id, vote.device, vote.mode, vote.votes.crouch ?? null, vote.votes.spike ?? null, vote.votes.dive ?? null, vote.comment, new Date(now)];
      const changed = await pool.query('UPDATE playtest_votes SET device=$2,mode=$3,crouch=$4,spike=$5,dive=$6,comment=$7,at=$8 WHERE id=$1', values);
      if (changed.rowCount) return true;
      return withTransaction(pool, async client => {
        // New numbers queue here, so the count below holds until the row is in. This transaction takes no other lock.
        await client.query("SELECT pg_advisory_xact_lock(hashtext('playtest_votes'))");
        const added = await client.query(`INSERT INTO playtest_votes(id,device,mode,crouch,spike,dive,comment,at)
          SELECT $1::uuid,$2,$3,$4,$5,$6,$7,$8::timestamptz WHERE (SELECT count(*) FROM playtest_votes) < $9
          ON CONFLICT(id) DO UPDATE SET device=EXCLUDED.device,mode=EXCLUDED.mode,crouch=EXCLUDED.crouch,spike=EXCLUDED.spike,dive=EXCLUDED.dive,comment=EXCLUDED.comment,at=EXCLUDED.at`, [...values, maxRows]);
        return (added.rowCount ?? 0) > 0;
      });
    },
    async all() {
      const r = await pool.query<Row>('SELECT device,mode,crouch,spike,dive,comment,at FROM playtest_votes ORDER BY at DESC,id');
      return r.rows.map(({ crouch, spike, dive, at, ...x }) => ({ ...x, votes: { ...(crouch && { crouch }), ...(spike && { spike }), ...(dive && { dive }) }, at: at.getTime() }));
    },
    purge: async now => (await pool.query('DELETE FROM playtest_votes WHERE at < $1', [new Date(playtestCutoff(now))])).rowCount ?? 0,
  };
}

/** Finished playtest matches by bot or online: the settled tickets whose rules switch the moves on. A match of two accounts is one ticket. */
export async function playtestMatches(pool: pg.Pool): Promise<Record<PlaytestVoteMessage['mode'], number>> {
  const r = await pool.query<{ bot: number; online: number }>(`SELECT count(*) FILTER (WHERE mode='bot')::int AS bot, count(*) FILTER (WHERE mode='online')::int AS online
    FROM match_tickets WHERE status='settled' AND rules->'moves' IS NOT NULL`);
  return { bot: r.rows[0]?.bot ?? 0, online: r.rows[0]?.online ?? 0 };
}
