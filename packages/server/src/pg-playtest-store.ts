import type pg from 'pg';
import type { PlaytestVoteMessage } from '@wobble/shared/protocol';
import { withTransaction } from './pg-transaction';
import { isEmptyVote, PLAYTEST_MAX_ROWS, playtestCutoff, type PlaytestStore } from './playtest-store';

type Thumb = 'up' | 'down' | null;
interface Row { device: PlaytestVoteMessage['device']; mode: PlaytestVoteMessage['mode']; crouch: Thumb; spike: Thumb; dive: Thumb; comment: string; at: Date; set_no: number | null; old: boolean }
const COLUMNS = 'device,mode,crouch,spike,dive,comment,at', CHANGE = COLUMNS.split(',').map(c => `${c}=EXCLUDED.${c}`).join(',');

/**
 * Votes on version 1 of the moves live in `playtest_votes`, votes on a set of numbers (#3065) in `playtest_set_votes`. The first table
 * keeps its shape, because an API from before the sets can still write it during a deployment.
 */
export function pgPlaytestStore(pool: pg.Pool, maxRows = PLAYTEST_MAX_ROWS): PlaytestStore {
  return {
    async save(vote, now) {
      if (isEmptyVote(vote)) {
        await pool.query('WITH v1 AS (DELETE FROM playtest_votes WHERE id=$1) DELETE FROM playtest_set_votes WHERE id=$1', [vote.id]);
        return true;
      }
      const values = [vote.id, vote.device, vote.mode, vote.votes.crouch ?? null, vote.votes.spike ?? null, vote.votes.dive ?? null, vote.comment, new Date(now), ...(vote.set === undefined ? [] : [vote.set])];
      const q = vote.set === undefined ? { table: 'playtest_votes', where: '', column: '', value: '', key: 'id' }
        : { table: 'playtest_set_votes', where: ' AND set_no=$9', column: ',set_no', value: ',$9::integer', key: 'id,set_no' };
      const changed = await pool.query(`UPDATE ${q.table} SET device=$2,mode=$3,crouch=$4,spike=$5,dive=$6,comment=$7,at=$8 WHERE id=$1${q.where}`, values);
      if (changed.rowCount) return true;
      return withTransaction(pool, async client => {
        // New votes queue here, so the count below holds until the row is in. This transaction takes no other lock.
        await client.query("SELECT pg_advisory_xact_lock(hashtext('playtest_votes'))");
        const added = await client.query(`INSERT INTO ${q.table}(id,${COLUMNS}${q.column})
          SELECT $1::uuid,$2,$3,$4,$5,$6,$7,$8::timestamptz${q.value} WHERE (SELECT count(*) FROM playtest_votes)+(SELECT count(*) FROM playtest_set_votes) < $${values.length + 1}
          ON CONFLICT(${q.key}) DO UPDATE SET ${CHANGE}`, [...values, maxRows]);
        return (added.rowCount ?? 0) > 0;
      });
    },
    async all() {
      const r = await pool.query<Row>(`SELECT ${COLUMNS},set_no,row_number() OVER (PARTITION BY id ORDER BY at DESC,set_no DESC NULLS LAST) > 1 AS old
        FROM (SELECT id,${COLUMNS},NULL::integer AS set_no FROM playtest_votes UNION ALL SELECT id,${COLUMNS},set_no FROM playtest_set_votes) v
        ORDER BY at DESC,id,set_no DESC NULLS LAST`);
      return r.rows.map(({ crouch, spike, dive, at, set_no, old, ...x }) => ({
        ...x, votes: { ...(crouch && { crouch }), ...(spike && { spike }), ...(dive && { dive }) }, at: at.getTime(), ...(set_no !== null && { set: set_no }), ...(old && { old }),
      }));
    },
    async purge(now) {
      const cutoff = [new Date(playtestCutoff(now))];
      const v1 = await pool.query('DELETE FROM playtest_votes WHERE at < $1', cutoff), sets = await pool.query('DELETE FROM playtest_set_votes WHERE at < $1', cutoff);
      return (v1.rowCount ?? 0) + (sets.rowCount ?? 0);
    },
  };
}

/** Finished playtest matches by bot or online: the settled tickets whose rules switch the moves on. A match of two accounts is one ticket. */
export async function playtestMatches(pool: pg.Pool): Promise<Record<PlaytestVoteMessage['mode'], number>> {
  const r = await pool.query<{ bot: number; online: number }>(`SELECT count(*) FILTER (WHERE mode='bot')::int AS bot, count(*) FILTER (WHERE mode='online')::int AS online
    FROM match_tickets WHERE status='settled' AND rules->'moves' IS NOT NULL AND rules->'team' IS NULL`);
  return { bot: r.rows[0]?.bot ?? 0, online: r.rows[0]?.online ?? 0 };
}
