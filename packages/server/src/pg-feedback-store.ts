import type pg from 'pg';
import { ADMIN_FEEDBACK_PAGE, FEEDBACK_RATINGS, type FeedbackRating, type FeedbackTech } from '@wobble/shared/protocol';
import { FEEDBACK_LIMITS, feedbackCutoff, replaySize, storedText, type FeedbackRow, type FeedbackStore } from './feedback-store';
import { withTransaction } from './pg-transaction';

interface Row { id: string; at: Date; body: string; account_id: string | null; name: string | null; rating: FeedbackRating | null; tech: FeedbackTech | null; kept: boolean; replay_bytes: number }

export function pgFeedbackStore(pool: pg.Pool, limits = FEEDBACK_LIMITS): FeedbackStore {
  return {
    async save(m, accountId, now, keepReplay = true) {
      const { bytes, fits } = replaySize(m), bug = m.kind === 'bug' ? m : null;
      const values = [m.id, m.kind, bug ? null : m.kind === 'feedback' ? m.rating : null, storedText(m), accountId, bug && JSON.stringify(bug.tech), bug?.replay && keepReplay && fits ? JSON.stringify(bug.replay) : null, bytes, new Date(now)];
      try {
        return await withTransaction(pool, async client => {
          // New messages queue here, so the count and the sum below hold until the row is in.
          await client.query("SELECT pg_advisory_xact_lock(hashtext('feedback_messages'))");
          const known = (await client.query<{ kept: boolean }>('SELECT replay IS NOT NULL AS kept FROM feedback_messages WHERE id=$1', [m.id])).rows[0];
          if (known) return { replay: known.kept };
          const added = await client.query(`INSERT INTO feedback_messages(id,kind,rating,body,account_id,tech,replay,replay_bytes,at)
            SELECT $1::uuid,$2,$3::smallint,$4,$5::uuid,$6::jsonb,$7::json,$8::integer,$9::timestamptz WHERE (SELECT count(*) FROM feedback_messages) < $10`, [...values, limits.rows]);
          if (!added.rowCount) return 'full' as const;
          if (values[6] === null) return { replay: false };
          await client.query(`UPDATE feedback_messages SET replay=NULL WHERE id IN (SELECT id FROM
            (SELECT id,sum(replay_bytes) OVER (ORDER BY at DESC,id DESC) AS total FROM feedback_messages WHERE replay IS NOT NULL) r WHERE total > $1)`, [limits.replayBytes]);
          return { replay: (await client.query('SELECT 1 FROM feedback_messages WHERE id=$1 AND replay IS NOT NULL', [m.id])).rowCount === 1 };
        });
      } catch (error) {
        // The account went between the login check and the insert.
        if (accountId !== null && (error as { code?: unknown }).code === '23503') return 'no-account';
        throw error;
      }
    },
    async ratings() {
      const r = await pool.query<{ week: string; rating: number; n: number }>(`SELECT to_char(date_trunc('week',at AT TIME ZONE 'UTC'),'YYYY-MM-DD') AS week,rating,count(*)::int AS n
        FROM feedback_messages WHERE rating IS NOT NULL GROUP BY 1,2 ORDER BY 1,2`);
      const counts = FEEDBACK_RATINGS.map(() => 0), weeks: { week: string; count: number; sum: number }[] = [];
      for (const { week, rating, n } of r.rows) {
        counts[rating - 1]! += n;
        if (weeks.at(-1)?.week !== week) weeks.push({ week, count: 0, sum: 0 });
        const last = weeks.at(-1)!; last.count += n; last.sum += n * rating;
      }
      return { counts, weeks };
    },
    async page(kind, from, limit = ADMIN_FEEDBACK_PAGE + 1) {
      const r = await pool.query<Row>(`SELECT f.id,f.at,f.body,f.account_id,e.name,f.rating,f.tech,f.replay IS NOT NULL AS kept,f.replay_bytes
        FROM feedback_messages f LEFT JOIN board_entries e ON e.account_id=f.account_id
        WHERE f.kind=$1 AND f.body <> '' AND ($2::timestamptz IS NULL OR (f.at,f.id) < ($2::timestamptz,$3::uuid)) ORDER BY f.at DESC,f.id DESC LIMIT $4`,
        [kind, from && new Date(from.at), from?.id ?? null, limit]);
      return r.rows.map((x): FeedbackRow => ({ id: x.id, at: x.at.getTime(), text: x.body, sender: x.account_id === null ? null : { accountId: x.account_id, name: x.name }, rating: x.rating,
        ...(x.tech && { tech: x.tech, replay: x.kept ? 'kept' : x.replay_bytes ? 'dropped' : 'none' }) }));
    },
    async replay(id) {
      return (await pool.query<{ body: unknown }>('SELECT replay AS body FROM feedback_messages WHERE id=$1 AND replay IS NOT NULL', [id])).rows[0] ?? null;
    },
    async purge(now) { return (await pool.query('DELETE FROM feedback_messages WHERE at < $1', [new Date(feedbackCutoff(now))])).rowCount ?? 0; },
    async deleteAllForAccount(accountId) { await pool.query('DELETE FROM feedback_messages WHERE account_id=$1', [accountId]); },
  };
}
