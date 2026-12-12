import { sanitizeVisitPath, VISIT_MAX_SEQ, type VisitMessage } from '@wobble/shared';
import type { VisitEventRow, VisitStart, VisitStore } from './visit-store';
import { createBatchWriter, withinMs } from './batch-writer';

const MAX_VISIT_AGE_MS = 24 * 3_600_000, LIVE_LIMIT = 20_000;

/**
 * Telemetry owns no gameplay promise: `observe` is synchronous and never throws, the queue is bounded (overflow drops), and a stuck
 * store only fills that queue. Heartbeats of one visit coalesce into one last-seen time per flush. The server clock stamps everything.
 */
export function createVisitRecorder(store: VisitStore, now: () => number, options: { queueLimit?: number; flushEveryMs?: number; rollUpEveryMs?: number; waitMs?: number } = {}) {
  const queueLimit = options.queueLimit ?? 2048, waitMs = options.waitMs ?? 1000;
  const visits: VisitStart[] = [], events: VisitEventRow[] = [], seen = new Map<string, number>();
  // Per live visit: its start and the seq numbers already queued. Oldest entries leave first.
  const live = new Map<string, { startedAt: number; seqs: Set<number> }>();
  let accepting = true, rolling: Promise<void> | null = null;
  const size = () => visits.length + seen.size + events.length;

  /** Whether the message was queued. A visit older than 24 h, a bad path and a full queue answer false. */
  function observe(m: VisitMessage): boolean {
    if (!accepting) return false;
    const at = now(), known = live.get(m.visit);
    // Unknown ids cannot consume queue or live-map capacity without a valid start.
    if (!known && m.first === undefined) return false;
    if (known && at - known.startedAt > MAX_VISIT_AGE_MS) return false;
    const isNew = !known && m.first !== undefined;
    const path = isNew ? sanitizeVisitPath(m.first!.path) : null;
    if (isNew && path === null) return false;
    const seqs = known?.seqs ?? new Set<number>(), newEvents: NonNullable<VisitMessage['events']> = [];
    for (const e of m.events ?? []) if (e.seq <= VISIT_MAX_SEQ && !seqs.has(e.seq) && !newEvents.some(n => n.seq === e.seq)) newEvents.push(e);
    const slot = isNew ? 1 : seen.has(m.visit) ? 0 : 1; // a heartbeat of a queued visit overwrites its last-seen time
    if (size() + slot + newEvents.length > queueLimit) return false;
    if (!known) { live.set(m.visit, { startedAt: at, seqs }); if (live.size > LIVE_LIMIT) live.delete(live.keys().next().value!); }
    for (const e of newEvents) { seqs.add(e.seq); events.push({ visitId: m.visit, seq: e.seq, at, kind: e.kind, mode: e.mode ?? null }); }
    if (isNew) visits.push({ id: m.visit, startedAt: at, referrerHost: m.first!.referrerHost ?? null, landingPath: path });
    else seen.set(m.visit, at);
    return true;
  }
  const flush = createBatchWriter({
    take: () => size() ? { visits: visits.slice(), seen: [...seen].map(([id, at]) => ({ id, at })), events: events.slice() } : null,
    persist: batch => store.persist(batch),
    commit: batch => {
      visits.splice(0, batch.visits.length); events.splice(0, batch.events.length);
      for (const s of batch.seen) if (seen.get(s.id) === s.at) seen.delete(s.id);
    },
  });
  /** Totals and retention; a failure is dropped here and tried again on the next tick. */
  function rollUp(): Promise<void> {
    rolling ??= Promise.resolve().then(() => store.rollUp(now())).then(() => undefined, () => undefined).finally(() => { rolling = null; });
    return rolling;
  }
  const flushTimer = setInterval(() => { void flush(); }, options.flushEveryMs ?? 5000);
  const rollTimer = setInterval(() => { void rollUp(); }, options.rollUpEveryMs ?? 3_600_000);
  flushTimer.unref(); rollTimer.unref();
  void rollUp(); // a restart must not skip a day
  return {
    observe, flush, rollUp,
    async close(): Promise<void> {
      accepting = false; clearInterval(flushTimer); clearInterval(rollTimer);
      await withinMs((async () => { await flush(); await flush(); })(), waitMs);
    },
  };
}
export type VisitRecorder = ReturnType<typeof createVisitRecorder>;
