import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryRoomMetricsStore, type RoomMetricBatch, type RoomMetricsStore } from '../src/room-metrics-store';
import { shutdown, shutdownAndExit } from '../src/shutdown';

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

  it('exits 0 once the graceful close finishes', async () => {
    const exits: number[] = [];
    shutdownAndExit({ close: async () => undefined }, { end: async () => undefined }, c => exits.push(c), 5000, () => undefined);
    await vi.waitFor(() => expect(exits).toEqual([0]));
  });

  it('forces exit 1 with a log line when the close never finishes', async () => {
    const exits: number[] = [];
    const logs: string[] = [];
    shutdownAndExit({ close: () => new Promise<void>(() => undefined) }, { end: async () => undefined }, c => exits.push(c), 30, m => logs.push(m));
    await vi.waitFor(() => expect(exits).toEqual([1]));
    expect(logs).toEqual(['shutdown exceeded 30 ms, forcing exit']);
  });

  it('exits 1 and logs when the close fails', async () => {
    const exits: number[] = [];
    const logs: string[] = [];
    shutdownAndExit({ close: async () => { throw new Error('boom'); } }, { end: async () => undefined }, c => exits.push(c), 5000, m => logs.push(m));
    await vi.waitFor(() => expect(exits).toEqual([1]));
    expect(logs).toEqual(['shutdown failed']);
  });

  it('sends a close frame to signaling clients on shutdown', async () => {
    const app = await buildApp({ store: memoryStore(), hashSecret: s => s, newSecret: () => 'x' });
    await app.ready();
    const ws = await app.injectWS('/signal');
    const closed = new Promise<number>(resolve => ws.on('close', code => resolve(code)));
    await shutdown(app, { end: async () => undefined });
    await expect(closed).resolves.toBeTypeOf('number');
  });
});
