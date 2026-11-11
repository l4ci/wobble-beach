import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoomMetrics } from '../src/room-metrics';
import { memoryRoomMetricsStore, type RoomMetricBatch, type RoomMetricsStore } from '../src/room-metrics-store';

const START = Date.UTC(2026, 10, 3);
afterEach(() => vi.useRealTimers());

function spyStore() {
  const inner = memoryRoomMetricsStore();
  const batches: RoomMetricBatch[] = [];
  const store: RoomMetricsStore = { read: t => inner.read(t), async persist(batch) { batches.push(structuredClone(batch)); await inner.persist(batch); } };
  return { store, batches, inner };
}

describe('821 idle room-metrics flushes', () => {
  it('writes nothing while idle until the idle interval has passed, then writes the watermark once', async () => {
    vi.useFakeTimers(); vi.setSystemTime(START);
    const { store, batches } = spyStore();
    const metrics = createRoomMetrics(store, Date.now, { idleEveryMs: 30_000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(batches).toHaveLength(1); // registers the run at start
    await vi.advanceTimersByTimeAsync(29_000);
    expect(batches).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(batches).toHaveLength(2);
    expect(batches[1]!.events).toEqual([]);
    expect(batches[1]!.watermark).toBe(START + 30_000);
    await vi.advanceTimersByTimeAsync(28_000); // 59 s: next idle write is due at 60 s
    expect(batches).toHaveLength(2);
    await metrics.close();
  });

  it('persists a queued event within about a second', async () => {
    vi.useFakeTimers(); vi.setSystemTime(START);
    const { store, batches } = spyStore();
    const metrics = createRoomMetrics(store, Date.now, { idleEveryMs: 30_000 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(batches).toHaveLength(1);
    metrics.observe('code');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(batches).toHaveLength(2);
    expect(batches[1]!.events.map(e => e.kind)).toEqual(['code']);
    await metrics.close();
  });

  it('keeps retrying after a failed write even with an empty queue', async () => {
    vi.useFakeTimers(); vi.setSystemTime(START);
    const { store, batches } = spyStore();
    let failing = false;
    const flaky: RoomMetricsStore = { read: store.read, persist: async b => { if (failing) throw new Error('db down'); await store.persist(b); } };
    const metrics = createRoomMetrics(flaky, Date.now, { idleEveryMs: 30_000 });
    await vi.advanceTimersByTimeAsync(0);
    failing = true;
    await vi.advanceTimersByTimeAsync(31_000); // idle write fails
    failing = false;
    await vi.advanceTimersByTimeAsync(1_000); // retried on the next tick, not after another idle interval
    expect(batches.length).toBeGreaterThanOrEqual(2);
    expect(batches.at(-1)!.gap).not.toBeNull();
    await metrics.close();
  });

  it('close() and snapshot() flush at once, and close marks the run closed', async () => {
    vi.useFakeTimers(); vi.setSystemTime(START);
    const { store, batches } = spyStore();
    const metrics = createRoomMetrics(store, Date.now, { idleEveryMs: 30_000 });
    await vi.advanceTimersByTimeAsync(0);
    const before = batches.length;
    vi.setSystemTime(START + 5_000);
    await metrics.snapshot(START + 5_000, 0);
    expect(batches.length).toBeGreaterThan(before);
    expect(batches.at(-1)!.watermark).toBe(START + 5_000);
    await metrics.close();
    expect(batches.at(-1)!.closed).toBe(true);
  });

  it('after a crash the gap on restart is bounded by the idle interval', async () => {
    vi.useFakeTimers(); vi.setSystemTime(START);
    const { store, batches, inner } = spyStore();
    const crashed = createRoomMetrics(store, Date.now, { idleEveryMs: 30_000 });
    await vi.advanceTimersByTimeAsync(100_000); // idle watermark stands at most 30 s old
    const last = batches.at(-1)!.watermark;
    expect(START + 100_000 - last).toBeLessThanOrEqual(31_000);
    vi.setSystemTime(START + 100_000); // the process dies here: no close()
    const restart = START + 100_000 + 5_000;
    vi.setSystemTime(restart);
    const next = createRoomMetrics(inner, Date.now, { idleEveryMs: 30_000 });
    await vi.advanceTimersByTimeAsync(0);
    const stats = await next.snapshot(restart, 0);
    expect(stats.coverage).toBe('incomplete');
    expect(stats.days.at(-1)!.coverage).toBe('incomplete');
    await next.close();
    crashed.close().catch(() => undefined);
  });
});
