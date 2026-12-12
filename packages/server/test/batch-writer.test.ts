import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBatchWriter, withinMs } from '../src/batch-writer';

afterEach(() => { vi.useRealTimers(); });

const gate = () => {
  let open!: () => void, shut!: (e: Error) => void;
  const done = new Promise<void>((resolve, reject) => { open = resolve; shut = reject; });
  return { done, open, shut };
};

describe('2245 shared batching writer', () => {
  it('joins a flush during a write instead of starting a second write', async () => {
    const queue = [1, 2], log: string[] = [], g = gate();
    const flush = createBatchWriter({
      take: () => { log.push(`take ${queue.length}`); return queue.slice(); },
      persist: async (b: number[]) => { log.push(`persist ${b.length}`); await g.done; },
      commit: b => { queue.splice(0, b.length); log.push('commit'); },
    });
    const first = flush();
    queue.push(3);
    const joined = flush();
    expect(joined).toBe(first);
    g.open();
    expect(await first).toBe(true);
    expect(queue).toEqual([3]);
    expect(await flush()).toBe(true);
    expect(log).toEqual(['take 2', 'persist 2', 'commit', 'take 1', 'persist 1', 'commit']);
  });
  it('takes the batch at the call and runs persist a microtask later', async () => {
    let fresh = 'old';
    const seen: string[] = [];
    const flush = createBatchWriter({
      take: () => fresh,
      persist: async b => { seen.push(`${b}/${fresh}`); },
      commit: () => {},
    });
    const write = flush();
    fresh = 'new';
    await write;
    expect(seen).toEqual(['old/new']);
  });
  it('answers true without a write when take returns null', async () => {
    const persist = vi.fn(async () => {});
    const flush = createBatchWriter({ take: () => null, persist, commit: () => {} });
    expect(await flush()).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });
  it('reports a failed write through fail, skips commit, and lets the next flush write again', async () => {
    const log: string[] = [];
    let broken = true;
    const flush = createBatchWriter<string, [boolean]>({
      take: closed => `batch closed=${closed}`,
      persist: async b => { log.push(b); if (broken) throw new Error('down'); },
      commit: () => log.push('commit'),
      fail: () => log.push('fail'),
    });
    expect(await flush(false)).toBe(false);
    broken = false;
    expect(await flush(true)).toBe(true);
    expect(log).toEqual(['batch closed=false', 'fail', 'batch closed=true', 'commit']);
  });
  it('withinMs answers the work, or null once the time passes, and clears its timer', async () => {
    vi.useFakeTimers();
    expect(await withinMs(Promise.resolve(7), 1000)).toBe(7);
    expect(vi.getTimerCount()).toBe(0);
    const stuck = withinMs(new Promise<number>(() => {}), 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await stuck).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
