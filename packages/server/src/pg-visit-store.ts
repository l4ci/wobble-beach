import type pg from 'pg';
import { seriesStart } from './admin-store';
import { inTransaction, withTransaction } from './pg-transaction';
import { DAY_ROWS, dayOf, dayStart, dayTotals, visitStatsFromRows, VISIT_LIVE_WINDOW_MS, VISIT_RETENTION_DAYS, type DayAggregate, type VisitStatRow, type VisitStore } from './visit-store';

const DAY = 86_400_000;
const DURATION_SQL = `CASE WHEN last_seen_at - started_at < 10000 THEN '<10s' WHEN last_seen_at - started_at < 60000 THEN '10-60s'
  WHEN last_seen_at - started_at < 300000 THEN '1-5m' WHEN last_seen_at - started_at < 1800000 THEN '5-30m' ELSE '30m+' END`;

/** One statement per table per flush (unnest); the roll-up is one transaction per UTC day. */
export function pgVisitStore(pool: pg.Pool): VisitStore {
  async function rollUpDay(c: pg.PoolClient, day: number, today: number, hasTotals: boolean): Promise<{ written: boolean; deleted: number }> {
    const from = day, to = day + DAY;
    return inTransaction(c, async c => {
      let written = false, deleted = 0;
      if (!hasTotals) {
        const agg: DayAggregate = { referrers: new Map(), durations: new Map(), matches: new Map(), registrations: 0 };
        for (const r of (await c.query<{ h: string | null; n: string }>('SELECT referrer_host AS h, count(*) AS n FROM visits WHERE started_at >= $1 AND started_at < $2 GROUP BY 1', [from, to])).rows) agg.referrers.set(r.h, Number(r.n));
        for (const r of (await c.query<{ b: string; n: string }>(`SELECT ${DURATION_SQL} AS b, count(*) AS n FROM visits WHERE started_at >= $1 AND started_at < $2 GROUP BY 1`, [from, to])).rows) agg.durations.set(r.b, Number(r.n));
        for (const r of (await c.query<{ kind: string; mode: string | null; n: string }>("SELECT kind, mode, count(*) AS n FROM visit_events WHERE at >= $1 AND at < $2 AND kind IN ('match-start','registered') GROUP BY 1, 2", [from, to])).rows) {
          if (r.kind === 'registered') agg.registrations += Number(r.n); else agg.matches.set(r.mode ?? '', Number(r.n));
        }
        const rows = dayTotals(dayOf(from), agg);
        await c.query(`INSERT INTO visit_daily(day, metric, key, value) SELECT $1, t.m, t.k, t.v FROM unnest($2::text[], $3::text[], $4::bigint[]) AS t(m, k, v)
          ON CONFLICT(day, metric, key) DO NOTHING`, [dayOf(from), rows.map(r => r.metric), rows.map(r => r.key), rows.map(r => r.value)]);
        written = true;
      }
      if (from < today - VISIT_RETENTION_DAYS * DAY) {
        deleted += (await c.query('DELETE FROM visits WHERE started_at >= $1 AND started_at < $2', [from, to])).rowCount ?? 0;
        deleted += (await c.query('DELETE FROM visit_events WHERE at >= $1 AND at < $2', [from, to])).rowCount ?? 0;
      }
      return { written, deleted };
    }, 'BEGIN ISOLATION LEVEL REPEATABLE READ');
  }
  return {
    async stats(now) {
      // One statement means all periods, the daily series and the live figures share one MVCC snapshot. No roll-up writes on reads.
      // `day` is the epoch day number of a series row; the `since` rows carry the earliest day of the totals and of the raw rows.
      // `v` and `e` group the raw rows of 30 days once, per day; every period and series row is a sum over them (#3171).
      const { rows } = await pool.query<{ days: number; metric: VisitStatRow['metric'] | 'since'; key: string | null; value: string; day: string | null }>(`WITH
        live AS (SELECT id FROM visits WHERE started_at <= $1 AND last_seen_at >= $4 AND last_seen_at <= $1),
        v AS (SELECT referrer_host, started_at / 86400000 AS day, count(*) FILTER (WHERE started_at >= $2) AS week, count(*) AS month,
          count(*) FILTER (WHERE started_at >= $5) AS series FROM visits WHERE started_at >= $3 AND started_at <= $1 GROUP BY 1, 2),
        e AS (SELECT mode, at / 86400000 AS day, count(*) FILTER (WHERE at >= $2) AS week, count(*) AS month,
          count(*) FILTER (WHERE at >= $5) AS series FROM visit_events WHERE at >= $3 AND at <= $1 AND kind = 'match-start' GROUP BY 1, 2)
        SELECT 0 AS days, 'visitors' AS metric, NULL::text AS key, count(*) AS value, NULL::bigint AS day FROM live
        UNION ALL SELECT 0, 'active', e.mode, count(*), NULL FROM live JOIN LATERAL (
          SELECT kind, mode FROM visit_events WHERE visit_id = live.id AND at <= $1 AND kind IN ('match-start', 'match-end') ORDER BY seq DESC LIMIT 1
        ) e ON e.kind = 'match-start' GROUP BY e.mode
        UNION ALL SELECT p.days, 'visits', NULL, sum(p.n), NULL FROM v CROSS JOIN LATERAL (VALUES (7, v.week), (30, v.month)) p(days, n) WHERE p.n > 0 GROUP BY p.days
        UNION ALL SELECT p.days, 'referrer', v.referrer_host, sum(p.n), NULL FROM v CROSS JOIN LATERAL (VALUES (7, v.week), (30, v.month)) p(days, n) WHERE p.n > 0 GROUP BY p.days, v.referrer_host
        UNION ALL SELECT p.days, 'matches', e.mode, sum(p.n), NULL FROM e CROSS JOIN LATERAL (VALUES (7, e.week), (30, e.month)) p(days, n) WHERE p.n > 0 GROUP BY p.days, e.mode
        UNION ALL SELECT $6::int, 'referrer', referrer_host, series, day FROM v WHERE series > 0
        UNION ALL SELECT $6::int, 'matches', mode, series, day FROM e WHERE series > 0
        UNION ALL SELECT 0, 'since', (SELECT min(day) FROM visit_daily), 0, least(
          (SELECT min(started_at) FROM visits WHERE started_at <= $1), (SELECT min(at) FROM visit_events WHERE at <= $1)) / 86400000`,
      [now, now - 7 * DAY, now - 30 * DAY, now - VISIT_LIVE_WINDOW_MS, seriesStart(now), DAY_ROWS]);
      const stats: VisitStatRow[] = [];
      let since: string | null = null;
      for (const r of rows) {
        const day = r.day === null ? null : dayOf(Number(r.day) * DAY);
        if (r.metric === 'since') { since = [r.key, day].filter((d): d is string => d !== null).sort()[0] ?? null; continue; }
        stats.push({ days: r.days, metric: r.metric, key: r.key, value: Number(r.value), day });
      }
      return visitStatsFromRows(now, stats, since);
    },
    async persist(batch) {
      if (!batch.visits.length && !batch.seen.length && !batch.events.length) return;
      await withTransaction(pool, async c => {
        if (batch.visits.length) await c.query(`INSERT INTO visits(id, started_at, last_seen_at, referrer_host, landing_path)
          SELECT t.id, t.s, t.s, t.r, t.p FROM unnest($1::text[], $2::bigint[], $3::text[], $4::text[]) AS t(id, s, r, p) ON CONFLICT(id) DO NOTHING`,
          [batch.visits.map(v => v.id), batch.visits.map(v => v.startedAt), batch.visits.map(v => v.referrerHost), batch.visits.map(v => v.landingPath)]);
        if (batch.seen.length) await c.query(`UPDATE visits SET last_seen_at = greatest(visits.last_seen_at, t.at)
          FROM (SELECT id, max(at) AS at FROM unnest($1::text[], $2::bigint[]) AS u(id, at) GROUP BY id) AS t WHERE visits.id = t.id`,
          [batch.seen.map(s => s.id), batch.seen.map(s => s.at)]);
        if (batch.events.length) await c.query(`INSERT INTO visit_events(visit_id, seq, at, kind, mode)
          SELECT t.v, t.s, t.at, t.k, t.m FROM unnest($1::text[], $2::int[], $3::bigint[], $4::text[], $5::text[]) AS t(v, s, at, k, m)
          JOIN visits ON visits.id = t.v ON CONFLICT(visit_id, seq) DO NOTHING`,
          [batch.events.map(e => e.visitId), batch.events.map(e => e.seq), batch.events.map(e => e.at), batch.events.map(e => e.kind), batch.events.map(e => e.mode)]);
      });
    },
    async rollUp(now) {
      const today = dayStart(now), written: string[] = [];
      let deleted = 0, failure: unknown;
      const c = await pool.connect();
      try {
        const days = (await c.query<{ d: string }>('SELECT started_at / 86400000 AS d FROM visits WHERE started_at < $1 UNION SELECT at / 86400000 FROM visit_events WHERE at < $1 ORDER BY d', [today])).rows.map(r => Number(r.d) * DAY);
        if (!days.length) return { days: [], deleted: 0 };
        const done = new Set((await c.query<{ day: string }>("SELECT day FROM visit_daily WHERE metric = 'visits' AND day = ANY($1::text[])", [days.map(dayOf)])).rows.map(r => r.day));
        for (const day of days) {
          const retained = day >= today - VISIT_RETENTION_DAYS * DAY;
          if (done.has(dayOf(day)) && retained) continue;
          try { const r = await rollUpDay(c, day, today, done.has(dayOf(day))); if (r.written) written.push(dayOf(day)); deleted += r.deleted; } catch (e) { failure ??= e; }
        }
      } finally { c.release(); }
      if (failure !== undefined) throw failure;
      return { days: written, deleted };
    },
    async daily(from, to) {
      const { rows } = await pool.query<{ day: string; metric: string; key: string; value: string }>(
        'SELECT day, metric, key, value FROM visit_daily WHERE day >= $1 AND day <= $2 ORDER BY day, metric COLLATE "C", key COLLATE "C"', [from, to]);
      return rows.map(r => ({ day: r.day, metric: r.metric, key: r.key, value: Number(r.value) }));
    },
  };
}
