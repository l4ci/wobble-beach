import { randomUUID } from 'node:crypto';
import type { AdminStats } from '@wobble/shared';
import type { RoomMetricEvent, RoomMetricsStore, RoomMetricsHistory } from './room-metrics-store';

type RoomStats = NonNullable<AdminStats['rooms']>;

/** Telemetry owns no gameplay promise. A stuck write occupies one bounded queue, never a room. */
export function createRoomMetrics(store: RoomMetricsStore, now: () => number, options: {
  queueLimit?: number; flushEveryMs?: number; waitMs?: number; /** Longest the watermark may stand still while nothing is queued (default 30 s); it also bounds the gap a crash leaves. */ idleEveryMs?: number;
} = {}) {
  const runId = randomUUID(), startedAt = now();
  const queue: RoomMetricEvent[] = [];
  const queueLimit = options.queueLimit ?? 256, waitMs = options.waitMs ?? 1000;
  let watermark = startedAt, accepting = true, failed = false;
  let gap: { from: number; to: number } | null = null;
  let writing: Promise<boolean> | null = null;
  let reading: { asOf: number; work: Promise<RoomMetricsHistory> } | null = null;
  function incomplete(from: number, to: number): void {
    gap = { from: Math.min(gap?.from ?? from, from), to: Math.max(gap?.to ?? to, to) };
  }
  function observe(kind: RoomMetricEvent['kind']): void {
    if (!accepting) return;
    const at = now();
    if (queue.length >= queueLimit) { incomplete(at, at + 1); return; }
    queue.push({ id: randomUUID(), at, kind });
  }
  function flush(closed = false): Promise<boolean> {
    if (writing) return writing;
    const events = queue.slice(), at = now();
    writing = Promise.resolve().then(async () => {
      try {
        await store.persist({ runId, startedAt, watermark: at, closed, events, gap: gap ? { ...gap } : null });
        queue.splice(0, events.length); watermark = at; failed = false; return true;
      } catch {
        incomplete(watermark, now()); failed = true; return false;
      } finally { writing = null; }
    });
    return writing;
  }
  async function bounded<T>(work: Promise<T>): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([work, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), waitMs); })]); }
    finally { if (timer) clearTimeout(timer); }
  }
  const idleMs = options.idleEveryMs ?? 30_000;
  // The timer only checks; with nothing queued and a young watermark it writes nothing. close() and snapshot() always flush.
  function tick(): void {
    if (queue.length === 0 && !failed && now() - watermark < idleMs) return;
    void flush();
  }
  const timer = setInterval(tick, options.flushEveryMs ?? 1000);
  timer.unref();
  void flush();
  return {
    observe,
    flush,
    async snapshot(asOf: number, current: number): Promise<RoomStats> {
      try {
        // A previous write can predate the request; follow it with a fresh watermark/batch.
        const saved = await bounded((async () => { await flush(); return flush(); })());
        if (saved === null) throw new Error('metrics timeout');
        // Admin refreshes also share at most one outstanding storage read.
        reading ??= { asOf, work: store.read(asOf).finally(() => { reading = null; }) };
        const readAt = reading.asOf;
        const history = await bounded(reading.work);
        if (!history) throw new Error('metrics timeout');
        // A concurrent earlier read is a lower bound; never label it exact at this request's later timestamp.
        // A later read or a different UTC window cannot represent this snapshot at all.
        if (readAt > asOf || Math.floor(readAt / 86_400_000) !== Math.floor(asOf / 86_400_000)) throw new Error('metrics snapshot changed');
        const days = history.days.map(day => {
          const start = Date.parse(day.day + 'T00:00:00Z'), end = start + 86_400_000;
          const uncertain = (gap && gap.from < end && gap.to >= start) || (readAt < asOf && day === history.days.at(-1));
          return uncertain && day.coverage !== 'uninstrumented' ? { ...day, coverage: 'incomplete' as const } : day;
        });
        const coverage = failed || !saved || days.some(d => d.coverage === 'incomplete') ? 'incomplete' : 'complete';
        return { current, scope: 'instance', since: history.since === null ? null : new Date(history.since).toISOString(), coverage, days };
      } catch {
        const today = Math.floor(asOf / 86_400_000) * 86_400_000;
        return { current, scope: 'instance', since: null, coverage: 'unavailable', days: Array.from({ length: 30 }, (_, i) => ({ day: new Date(today - (29 - i) * 86_400_000).toISOString().slice(0, 10), code: null, quick: null, coverage: 'unavailable' })) };
      }
    },
    async close(): Promise<void> {
      accepting = false; clearInterval(timer);
      await bounded((async () => { await flush(); await flush(true); })());
    },
  };
}
