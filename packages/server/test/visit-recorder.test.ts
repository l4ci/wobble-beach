import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVisitRecorder } from '../src/visit-recorder';
import { memoryVisitStore, type VisitBatch, type VisitStore } from '../src/visit-store';

const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const T0 = Date.UTC(2026, 10, 3, 12);
afterEach(() => { vi.useRealTimers(); });
const spyStore = (over: Partial<VisitStore> = {}) => {
  const base = memoryVisitStore(), batches: VisitBatch[] = [];
  return { base, batches, store: { ...base, persist: async (b: VisitBatch) => { batches.push(b); await base.persist(b); }, ...over } as VisitStore };
};

describe('948 visit recorder', () => {
  it('accepts a first message and reports false for an unusable path', () => {
    const { store } = spyStore(), r = createVisitRecorder(store, () => T0, { flushEveryMs: 1e9, rollUpEveryMs: 1e9 });
    expect(r.observe({ visit: id(1), first: { path: '/ok' } })).toBe(true);
    expect(r.observe({ visit: id(2), first: { path: 'no-slash' } })).toBe(false);
    return r.close();
  });
  it('ignores unknown heartbeats and events without queue slots or store writes', async () => {
    const { store, batches, base } = spyStore();
    const r = createVisitRecorder(store, () => T0, { queueLimit: 2, flushEveryMs: 1e9, rollUpEveryMs: 1e9 });
    try {
      expect(r.observe({ visit: id(1) })).toBe(false);
      expect(r.observe({ visit: id(2), events: [{ seq: 1, kind: 'registered' }] })).toBe(false);
      await r.flush();
      expect(batches).toEqual([]);
      expect(r.observe({ visit: id(3), first: { path: '/' } })).toBe(true);
      await r.flush();
      expect(r.observe({ visit: id(3), events: [{ seq: 1, kind: 'registered' }] })).toBe(true);
      await r.flush();
      expect(base.dump()).toMatchObject({ visits: [{ id: id(3) }], events: [{ visitId: id(3), seq: 1 }] });
    } finally { await r.close(); }
  });
  it('writes the queue on flush and clears it, so the next flush has nothing to write', async () => {
    const { store, batches, base } = spyStore(), r = createVisitRecorder(store, () => T0, { flushEveryMs: 1e9, rollUpEveryMs: 1e9 });
    r.observe({ visit: id(1), first: { path: '/' } });
    expect(await r.flush()).toBe(true);
    expect(await r.flush()).toBe(true);
    expect(batches).toHaveLength(1);
    expect(base.dump().visits).toHaveLength(1);
    await r.close();
  });
  it('keeps the queue when the store fails and writes it on the next flush', async () => {
    let fail = true;
    const { store, base } = spyStore(); const flaky: VisitStore = { ...store, persist: async b => { if (fail) throw new Error('down'); await base.persist(b); } };
    const r = createVisitRecorder(flaky, () => T0, { flushEveryMs: 1e9, rollUpEveryMs: 1e9 });
    r.observe({ visit: id(1), first: { path: '/' }, events: [{ seq: 1, kind: 'registered' }] });
    expect(await r.flush()).toBe(false);
    fail = false;
    expect(await r.flush()).toBe(true);
    expect(base.dump()).toMatchObject({ visits: [{ id: id(1) }], events: [{ seq: 1 }] });
    await r.close();
  });
  it('drops a message when the queue is full, never throws, and accepts again after a flush', async () => {
    const { store } = spyStore(), r = createVisitRecorder(store, () => T0, { queueLimit: 3, flushEveryMs: 1e9, rollUpEveryMs: 1e9 });
    const results = [1, 2, 3, 4, 5].map(i => r.observe({ visit: id(i), first: { path: '/' } }));
    expect(results).toEqual([true, true, true, false, false]);
    await r.flush();
    expect(r.observe({ visit: id(6), first: { path: '/' } })).toBe(true);
    await r.close();
  });
  it('heartbeats of one visit cost one queue slot', () => {
    const { store } = spyStore(), r = createVisitRecorder(store, () => T0, { queueLimit: 2, flushEveryMs: 1e9, rollUpEveryMs: 1e9 });
    expect(r.observe({ visit: id(1), first: { path: '/' } })).toBe(true);
    for (let i = 0; i < 50; i++) expect(r.observe({ visit: id(1) })).toBe(true);
    return r.close();
  });
  it('observe stays synchronous while a write is stuck', async () => {
    const r = createVisitRecorder({ ...memoryVisitStore(), persist: () => new Promise(() => {}) }, () => T0, { flushEveryMs: 1e9, rollUpEveryMs: 1e9, waitMs: 20 });
    r.observe({ visit: id(1), first: { path: '/' } });
    void r.flush();
    expect(r.observe({ visit: id(1) })).toBe(true);
    await r.close(); // bounded: returns although the write never ends
  });
  it('refuses messages after close', async () => {
    const { store } = spyStore(), r = createVisitRecorder(store, () => T0, { flushEveryMs: 1e9, rollUpEveryMs: 1e9 });
    await r.close();
    expect(r.observe({ visit: id(1), first: { path: '/' } })).toBe(false);
  });
  it('flushes on a timer', async () => {
    vi.useFakeTimers();
    const { store, base } = spyStore(), r = createVisitRecorder(store, () => T0, { flushEveryMs: 5000, rollUpEveryMs: 1e9 });
    r.observe({ visit: id(1), first: { path: '/' } });
    await vi.advanceTimersByTimeAsync(5000);
    expect(base.dump().visits).toHaveLength(1);
    await r.close();
  });
  it('rolls up on its own timer and swallows a failing roll-up', async () => {
    vi.useFakeTimers();
    const rollUp = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue({ days: [], deleted: 0 });
    const r = createVisitRecorder({ ...memoryVisitStore(), rollUp }, () => T0, { flushEveryMs: 1e9, rollUpEveryMs: 1000 });
    await vi.advanceTimersByTimeAsync(2500);
    expect(rollUp.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(rollUp).toHaveBeenCalledWith(T0);
    await r.close();
  });
});
