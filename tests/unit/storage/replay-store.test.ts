import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { KEYS } from '../../../src/storage/keys';
import { KvRepository, type KeyValueStore } from '../../../src/storage/kv-repository';
import { encodeReplay } from '../../../src/storage/replay-codec';
import { ReplayStore } from '../../../src/storage/replay-store';

const DOC_BYTES = 512 * 1024, STORE_BYTES = 2 * 1024 * 1024, RESERVE_BYTES = 512 * 1024;
const size = (values: Map<string, string>) => [...values].reduce((n, [k, v]) => n + 2 * (k.length + v.length), 0);
function fixture(id: string, padding = 0) {
  return encodeReplay({ seed: 1, rules: { mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, frames: [] }, {
    id, createdAt: Number(id) || 0, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']],
    ballStyle: 0, build: 'x'.repeat(padding), marks: [], finalChecksum: 0, score: [15, 8], sets: [1, 0],
  });
}
function storage(quota = Infinity) {
  const values = new Map<string, string>(), writes: string[] = [];
  const kv: KeyValueStore = {
    get: k => values.get(k) ?? null,
    set: (k, v) => {
      writes.push(k);
      const candidate = new Map(values); candidate.set(k, v);
      if (size(candidate) > quota) throw new Error('QuotaExceededError');
      values.set(k, v);
    },
    remove: k => { values.delete(k); },
  };
  return { kv, values, writes };
}

describe('bounded replay persistence', () => {
  it('refuses an oversize exact analog recording without consuming storage', () => {
    const { kv, values } = storage(), store = new ReplayStore(kv), doc = fixture('1');
    const idle = { left: false, right: false, jump: false, jumpPressed: false, axis: 0, dragX: null };
    doc.runs = Array.from({ length: 3000 }, (_, i) => ({ count: 1, frames: [{ ...idle, axis: i / 3000, dragX: i / 17 }, idle] }));
    doc.length = doc.runs.length;
    expect(JSON.stringify(doc).length * 2).toBeGreaterThan(DOC_BYTES);
    expect(store.save(doc)).toBe(false);
    expect(values.size).toBe(0);
  });

  it('bounds all serialized bodies, keys and index even when five docs exceed the budget', () => {
    const { kv, values } = storage(), store = new ReplayStore(kv);
    for (let i = 1; i <= 6; i++) {
      expect(store.save(fixture(String(i), 230_000))).toBe(true);
      expect(size(values)).toBeLessThanOrEqual(STORE_BYTES);
      expect(values.has('bv.replays.reserve')).toBe(false);
    }
    expect(store.list().map(d => d.id)).toEqual(['6', '5', '4', '3']);
    expect(values.has(KEYS.replay('1'))).toBe(false);
  });

  it('evicts the sixth match before attempting its body write', () => {
    const { kv, values } = storage(), store = new ReplayStore(kv);
    for (let i = 1; i <= 5; i++) expect(store.save(fixture(String(i)))).toBe(true);
    const set = kv.set;
    kv.set = (k, v) => {
      if (k === KEYS.replay('6')) expect(values.has(KEYS.replay('1'))).toBe(false);
      set(k, v);
    };
    expect(store.save(fixture('6'))).toBe(true);
    expect(store.list().map(d => d.id)).toEqual(['6', '5', '4', '3', '2']);
  });

  it('retries a quota failure by evicting old replays and leaves headroom for profile writes', async () => {
    const { kv, values, writes } = storage(RESERVE_BYTES + 150_000), store = new ReplayStore(kv);
    expect(store.save(fixture('1', 50_000))).toBe(true);
    expect(store.save(fixture('2', 50_000))).toBe(true);
    expect(store.list().map(d => d.id)).toEqual(['2']);
    expect(writes.filter(k => k === KEYS.replay('2')).length).toBeGreaterThan(1);
    // Use the freed reserve, then perform a real repository save on the same store.
    kv.set('profile-existing', 'x'.repeat((RESERVE_BYTES - 4096) / 2));
    const repo = new KvRepository(kv, () => 'p');
    expect(await repo.saveStreak(1, { cur: 3, best: 3 })).toEqual({ ok: true });
    expect(await repo.loadStreak(1)).toEqual({ cur: 3, best: 3 });
    expect(values.has('bv.replays.reserve')).toBe(false);
  });

  it('drops a new replay when headroom cannot be retained and keeps profiles writable', async () => {
    const { kv, values } = storage(RESERVE_BYTES + 100_000), store = new ReplayStore(kv);
    expect(store.save(fixture('1'))).toBe(true);
    kv.set('profile-existing', 'x'.repeat(60_000));
    expect(store.save(fixture('2'))).toBe(false);
    expect(store.list()).toEqual([]);
    expect([...values.keys()].filter(k => k.startsWith('bv.replay'))).toEqual([]);
    const repo = new KvRepository(kv, () => 'p');
    const stats = await repo.loadStats('p'); stats.gold = 123; stats.xp = 456;
    expect(await repo.saveStats('p', stats)).toEqual({ ok: true });
    expect(await repo.loadStats('p')).toMatchObject({ gold: 123, xp: 456 });
  });

  it.each(['body', 'index'])('cleans up after a failed %s write, including replacement ids', failure => {
    const { kv, values } = storage(), store = new ReplayStore(kv);
    expect(store.save(fixture('1'))).toBe(true);
    const set = kv.set;
    kv.set = (k, v) => {
      if (failure === 'body' ? k === KEYS.replay('1') : k === KEYS.replays && v.includes('1')) throw new Error('write failed');
      set(k, v);
    };
    expect(store.save(fixture('1', 10))).toBe(false);
    expect(store.list()).toEqual([]);
    expect(values.has(KEYS.replay('1'))).toBe(false);
    expect(values.get(KEYS.replays) ?? '[]').not.toContain('1');
  });
});
