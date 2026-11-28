import { VISIT_MODES, type AdminStats, type VisitEventKind, type VisitMode } from '@wobble/shared';
import { seriesDays, seriesStart } from './admin-store';

export interface VisitStart { id: string; startedAt: number; referrerHost: string | null; landingPath: string | null }
export interface VisitSeen { id: string; at: number }
export interface VisitEventRow { visitId: string; seq: number; at: number; kind: VisitEventKind; mode: VisitMode | null }
/** One flush: new visits, one last-seen time per visit (`seen`), and events. A store skips events of unknown visits and never creates a visit from `seen`. */
export interface VisitBatch { visits: VisitStart[]; seen: VisitSeen[]; events: VisitEventRow[] }
export interface VisitRow { id: string; startedAt: number; lastSeenAt: number; referrerHost: string | null; landingPath: string | null }
export interface VisitDailyRow { day: string; metric: string; key: string; value: number }
export interface VisitStore {
  /** Read-only snapshot from retained raw rows: live activity, rolling 7/30-day counts and the 30 UTC-day series. */
  stats(now: number): Promise<VisitStats>;
  persist(batch: VisitBatch): Promise<void>;
  /** Writes totals for each finished UTC day without them, then deletes raw rows older than 90 days whose day has totals. Idempotent. */
  rollUp(now: number): Promise<{ days: string[]; deleted: number }>;
  /** Totals of the days `from`..`to` (YYYY-MM-DD, inclusive), ordered by day, metric, key. */
  daily(from: string, to: string): Promise<VisitDailyRow[]>;
}
export interface MemoryVisitStore extends VisitStore { dump(): { visits: VisitRow[]; events: VisitEventRow[] } }

const DAY = 86_400_000;
export const VISIT_RETENTION_DAYS = 90;
export const VISIT_TOP_REFERRERS = 50;
export const VISIT_LIVE_WINDOW_MS = 60_000;
export type VisitStats = Extract<NonNullable<AdminStats['tracking']>, { coverage: 'recorded' }>;
export interface VisitStatRow {
  /** 0: live; 7 or 30: a rolling window; `DAY_ROWS`: one UTC day, named by `day`. */
  days: number;
  metric: 'visitors' | 'active' | 'visits' | 'referrer' | 'matches' | 'registrations';
  key: string | null;
  value: number;
  day?: string | null;
}
export const DAY_ROWS = -1;
const modeCounts = (): Record<VisitMode, number> => ({ solo: 0, '2p': 0, bots: 0, tournament: 0, online: 0 });
/** Both adapters return aggregates only; direct referrers stay null so a host named `direct` is distinct. */
export function visitStatsFromRows(now: number, rows: VisitStatRow[], since: string | null): VisitStats {
  const days = seriesDays(now).map(day => ({ day, visits: 0, directVisits: 0, matches: modeCounts(), registrations: 0 }));
  const result: VisitStats = {
    coverage: 'recorded',
    live: { windowSeconds: VISIT_LIVE_WINDOW_MS / 1000, visitors: 0, matches: { ...modeCounts(), total: 0 } },
    periods: ([7, 30] as const).map(days => ({ days, from: new Date(now - days * DAY).toISOString(), to: new Date(now).toISOString(), visits: 0, directVisits: 0, referrers: [], matches: modeCounts(), registrations: 0 })),
    daily: { window: 'utc-days', since, days },
  };
  for (const r of rows) {
    const mode = VISIT_MODES.find(m => m === r.key);
    if (r.days === 0) {
      if (r.metric === 'visitors') result.live.visitors += r.value;
      if (r.metric === 'active' && mode) { result.live.matches[mode] += r.value; result.live.matches.total += r.value; }
      continue;
    }
    if (r.days === DAY_ROWS) {
      const d = days.find(d => d.day === r.day);
      if (!d) continue;
      // A day's visits arrive as `referrer` rows: their sum is the day's total, the null host is direct.
      if (r.metric === 'referrer') { d.visits += r.value; if (r.key === null) d.directVisits += r.value; }
      if (r.metric === 'registrations') d.registrations += r.value;
      if (r.metric === 'matches' && mode) d.matches[mode] += r.value;
      continue;
    }
    const p = result.periods.find(p => p.days === r.days);
    if (!p) continue;
    if (r.metric === 'visits') p.visits += r.value;
    if (r.metric === 'registrations') p.registrations += r.value;
    if (r.metric === 'matches' && mode) p.matches[mode] += r.value;
    if (r.metric === 'referrer') {
      if (r.key === null) p.directVisits += r.value;
      else p.referrers.push({ host: r.key, visits: r.value });
    }
  }
  for (const p of result.periods) p.referrers = p.referrers.sort((a, b) => b.visits - a.visits || (a.host < b.host ? -1 : a.host > b.host ? 1 : 0)).slice(0, VISIT_TOP_REFERRERS);
  return result;
}
export const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);
export const dayStart = (at: number): number => Math.floor(at / DAY) * DAY;
export const DURATION_BUCKETS = ['<10s', '10-60s', '1-5m', '5-30m', '30m+'] as const;
export const durationBucket = (ms: number): typeof DURATION_BUCKETS[number] => ms < 10_000 ? '<10s' : ms < 60_000 ? '10-60s' : ms < 300_000 ? '1-5m' : ms < 1_800_000 ? '5-30m' : '30m+';

/** What one UTC day's raw rows add up to; the shape both adapters hand to `dayTotals`. */
export interface DayAggregate {
  /** Visits per referrer host; `null` is a direct visit. */
  referrers: Map<string | null, number>;
  durations: Map<string, number>;
  matches: Map<string, number>;
  registrations: number;
}
/** The `visit_daily` rows of one day. `visits` and `registrations` always exist, so a quiet day still has totals; the referrer list is the top hosts, the rest folded into `other`. */
export function dayTotals(day: string, a: DayAggregate): VisitDailyRow[] {
  const rows: VisitDailyRow[] = [];
  const add = (metric: string, key: string, value: number) => rows.push({ day, metric, key, value });
  let visits = 0, other = 0;
  for (const n of a.durations.values()) visits += n;
  add('visits', '', visits);
  const hosts = [...a.referrers].filter((e): e is [string, number] => e[0] !== null).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  hosts.forEach(([host, n], i) => { if (i < VISIT_TOP_REFERRERS) add('referrer', host, n); else other += n; });
  if (other) add('referrer', 'other', other);
  const direct = a.referrers.get(null);
  if (direct) add('referrer', 'direct', direct);
  for (const [bucket, n] of a.durations) add('duration', bucket, n);
  for (const [mode, n] of [...a.matches].sort()) add('matches', mode, n);
  add('registrations', '', a.registrations);
  return rows;
}

export function memoryVisitStore(): MemoryVisitStore {
  const visits = new Map<string, VisitRow>(), events = new Map<string, VisitEventRow>(), daily = new Map<string, VisitDailyRow>();
  const rowKey = (r: VisitDailyRow) => `${r.day}\0${r.metric}\0${r.key}`;
  const hasTotals = (day: string) => daily.has(`${day}\0visits\0`);
  const bump = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
  return {
    async stats(now) {
      const rows = new Map<string, VisitStatRow>();
      const add = (days: number, metric: VisitStatRow['metric'], key: string | null = null, day: string | null = null) => {
        const id = JSON.stringify([days, metric, key, day]), row = rows.get(id);
        if (row) row.value++; else rows.set(id, { days, metric, key, value: 1, day });
      };
      const latest = new Map<string, VisitEventRow>();
      for (const e of events.values()) if (e.at <= now && e.kind !== 'registered' && e.seq > (latest.get(e.visitId)?.seq ?? -1)) latest.set(e.visitId, e);
      for (const v of visits.values()) if (v.startedAt <= now && v.lastSeenAt >= now - VISIT_LIVE_WINDOW_MS && v.lastSeenAt <= now) {
        add(0, 'visitors');
        const e = latest.get(v.id);
        if (e?.kind === 'match-start') add(0, 'active', e.mode);
      }
      for (const days of [7, 30]) {
        const from = now - days * DAY;
        for (const v of visits.values()) if (v.startedAt >= from && v.startedAt <= now) { add(days, 'visits'); add(days, 'referrer', v.referrerHost); }
        for (const e of events.values()) if (e.at >= from && e.at <= now) {
          if (e.kind === 'match-start') add(days, 'matches', e.mode);
          if (e.kind === 'registered') add(days, 'registrations');
        }
      }
      const first = seriesStart(now);
      for (const v of visits.values()) if (v.startedAt >= first && v.startedAt <= now) add(DAY_ROWS, 'referrer', v.referrerHost, dayOf(v.startedAt));
      for (const e of events.values()) if (e.at >= first && e.at <= now) {
        if (e.kind === 'match-start') add(DAY_ROWS, 'matches', e.mode, dayOf(e.at));
        if (e.kind === 'registered') add(DAY_ROWS, 'registrations', null, dayOf(e.at));
      }
      // Daily totals outlive the raw rows, so they can name an earlier first day.
      const recorded = [...[...daily.values()].map(r => r.day), ...[...visits.values()].map(v => v.startedAt).concat([...events.values()].map(e => e.at)).filter(at => at <= now).map(dayOf)];
      return visitStatsFromRows(now, [...rows.values()], recorded.sort()[0] ?? null);
    },
    async persist(batch) {
      for (const v of batch.visits) if (!visits.has(v.id)) visits.set(v.id, { id: v.id, startedAt: v.startedAt, lastSeenAt: v.startedAt, referrerHost: v.referrerHost, landingPath: v.landingPath });
      for (const s of batch.seen) { const v = visits.get(s.id); if (v) v.lastSeenAt = Math.max(v.lastSeenAt, s.at); }
      for (const e of batch.events) { const k = `${e.visitId}\0${e.seq}`; if (visits.has(e.visitId) && !events.has(k)) events.set(k, { ...e }); }
    },
    async rollUp(now) {
      const today = dayStart(now), cutoff = today - VISIT_RETENTION_DAYS * DAY;
      const days = new Set<number>();
      for (const v of visits.values()) days.add(dayStart(v.startedAt));
      for (const e of events.values()) days.add(dayStart(e.at));
      const written: string[] = []; let deleted = 0;
      for (const start of [...days].filter(d => d < today).sort((x, y) => x - y)) {
        const day = dayOf(start), end = start + DAY;
        if (!hasTotals(day)) {
          const agg: DayAggregate = { referrers: new Map(), durations: new Map(), matches: new Map(), registrations: 0 };
          for (const v of visits.values()) if (v.startedAt >= start && v.startedAt < end) { bump(agg.referrers, v.referrerHost); bump(agg.durations, durationBucket(v.lastSeenAt - v.startedAt)); }
          for (const e of events.values()) if (e.at >= start && e.at < end) { if (e.kind === 'match-start') bump(agg.matches, e.mode ?? ''); else if (e.kind === 'registered') agg.registrations++; }
          for (const r of dayTotals(day, agg)) daily.set(rowKey(r), r);
          written.push(day);
        }
        if (start < cutoff) {
          for (const [id, v] of visits) if (v.startedAt >= start && v.startedAt < end) { visits.delete(id); deleted++; }
          for (const [k, e] of events) if (e.at >= start && e.at < end) { events.delete(k); deleted++; }
        }
      }
      return { days: written, deleted };
    },
    async daily(from, to) {
      return [...daily.values()].filter(r => r.day >= from && r.day <= to).sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : a.metric !== b.metric ? (a.metric < b.metric ? -1 : 1) : a.key < b.key ? -1 : a.key > b.key ? 1 : 0).map(r => ({ ...r }));
    },
    dump: () => ({ visits: [...visits.values()].sort((a, b) => a.id < b.id ? -1 : 1).map(v => ({ ...v })), events: [...events.values()].map(e => ({ ...e })).sort((a, b) => a.visitId < b.visitId ? -1 : a.visitId > b.visitId ? 1 : a.seq - b.seq) }),
  };
}
