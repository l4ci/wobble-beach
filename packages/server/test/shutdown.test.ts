import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryRoomMetricsStore, type RoomMetricBatch, type RoomMetricsStore } from '../src/room-metrics-store';
import { shutdown } from '../src/shutdown';

describe('854 shutdown order', () => {
  it('flushes the metrics and marks the run closed before the pool ends', async () => {
    const order: string[] = [];
    const inner = memoryRoomMetricsStore();
    const store: RoomMetricsStore = {
      read: now => inner.read(now),
      async persist(batch: RoomMetricBatch) { order.push(batch.closed ? 'persist closed' : 'persist'); await inner.persist(batch); },
    };
    const app = await buildApp({ store: memoryStore(), hashSecret: s => s, newSecret: () => 'x', metrics: { store, flushEveryMs: 100000 } });
    await app.ready();
    await shutdown(app, { end: async () => { order.push('pool end'); } });
    expect(order.at(-1)).toBe('pool end');
    expect(order.indexOf('persist closed')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('persist closed')).toBeLessThan(order.indexOf('pool end'));
  });

  it('a pool that never drains does not hold the shutdown past its bound', async () => {
    const app = await buildApp({ store: memoryStore(), hashSecret: s => s, newSecret: () => 'x' });
    const started = Date.now();
    await shutdown(app, { end: () => new Promise<void>(() => undefined) }, 50);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('still ends the pool when closing the app fails, and reports the failure', async () => {
    let ended = false;
    await expect(shutdown({ close: async () => { throw new Error('close failed'); } }, { end: async () => { ended = true; } })).rejects.toThrow('close failed');
    expect(ended).toBe(true);
  });
});
