import { CONNECT_FAILURE_REASONS, CONNECT_SUCCESS_PATHS, CONNECT_TIME_BUCKET_IDS, type ConnectTimeBucket } from '@wobble/shared/protocol';

/** Anonymous daily counts of online connection outcomes (#2581): failures by reason, successes by path, each by time bucket. */
export type ConnectOutcomeKind = 'failure' | 'success';
export interface ConnectOutcomeRow { day: string; kind: ConnectOutcomeKind; key: string; bucket: ConnectTimeBucket; count: number }
export interface ConnectOutcomeStore {
  /** Raise one daily count. `at` only picks the UTC day. Rejects a kind, key or bucket outside the closed sets, writing nothing. */
  record(at: number, kind: ConnectOutcomeKind, key: string, bucket: string): Promise<void>;
  /** The rows of the last 30 UTC days (today and 29 before), ordered by day, kind, key, bucket. */
  read(now: number): Promise<ConnectOutcomeRow[]>;
  /** Deletes the rows of days before the last 30, also when nothing is recorded any more. */
  purge(now: number): Promise<void>;
}
const KEYS: Record<ConnectOutcomeKind, readonly string[]> = { failure: CONNECT_FAILURE_REASONS, success: CONNECT_SUCCESS_PATHS };
/** The most rows one day can hold: the closed key sets times the time buckets. */
export const CONNECT_OUTCOME_MAX_ROWS_PER_DAY = (CONNECT_FAILURE_REASONS.length + CONNECT_SUCCESS_PATHS.length) * CONNECT_TIME_BUCKET_IDS.length;
export const CONNECT_OUTCOME_DAYS = 30;
const DAY = 86_400_000;
const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);
/** The first UTC day (inclusive) still kept when `at` is the clock. */
export const connectOutcomeCutoffDay = (at: number): string => dayOf(Math.floor(at / DAY) * DAY - (CONNECT_OUTCOME_DAYS - 1) * DAY);
export const connectOutcomeDay = (at: number): string => {
  if (!Number.isFinite(at)) throw new Error('connect outcome: invalid time');
  return dayOf(at);
};
/** Throws unless the triple belongs to the closed sets; both stores call it before they write. */
export function assertConnectOutcome(kind: string, key: string, bucket: string): void {
  if (!(kind === 'failure' || kind === 'success') || !KEYS[kind].includes(key) || !(CONNECT_TIME_BUCKET_IDS as readonly string[]).includes(bucket)) throw new Error('connect outcome: value outside the closed sets');
}
const byRow = (a: ConnectOutcomeRow, b: ConnectOutcomeRow): number => a.day.localeCompare(b.day) || a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key) || a.bucket.localeCompare(b.bucket);

export const CONNECT_OUTCOME_PURGE_INTERVAL_MS = 60 * 60 * 1000;
/** Purges once now and then every hour: the privacy policy names the period, so it must not depend on new connections. Returns the stop function. */
export function startConnectOutcomePurge(store: Pick<ConnectOutcomeStore, 'purge'>, now: () => number = Date.now, onError: (error: unknown) => void = console.error): () => void {
  const run = (): void => { void store.purge(now()).catch(onError); };
  run();
  const timer = setInterval(run, CONNECT_OUTCOME_PURGE_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}

export function memoryConnectOutcomeStore(): ConnectOutcomeStore & { size(): number } {
  const rows = new Map<string, ConnectOutcomeRow>();
  const prune = (at: number): void => {
    const cutoff = connectOutcomeCutoffDay(at);
    for (const [k, r] of rows) if (r.day < cutoff) rows.delete(k);
  };
  return {
    async purge(now) { prune(now); },
    async record(at, kind, key, bucket) {
      assertConnectOutcome(kind, key, bucket);
      const day = connectOutcomeDay(at), id = `${day}|${kind}|${key}|${bucket}`;
      const row = rows.get(id);
      if (row) row.count++; else rows.set(id, { day, kind, key, bucket: bucket as ConnectTimeBucket, count: 1 });
      prune(at);
    },
    async read(now) {
      const cutoff = connectOutcomeCutoffDay(now), last = dayOf(now);
      return [...rows.values()].filter(r => r.day >= cutoff && r.day <= last).map(r => ({ ...r })).sort(byRow);
    },
    size: () => rows.size,
  };
}
