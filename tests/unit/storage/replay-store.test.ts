import { describe, expect, it } from 'vitest';
import { REPLAY_BODY_BYTES } from '@wobble/shared';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { KEYS } from '../../../src/storage/keys';
import { KvRepository, type KeyValueStore } from '../../../src/storage/kv-repository';
import { decodeReplay, encodeReplay, type ReplayDoc } from '../../../src/storage/replay-codec';
import { fromFlags } from '../../../src/sim/input-frame';
import { quantAxis } from '../../../src/sim/input-grid';
import type { PlaceFrames } from '../../../src/sim/replay';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch, type InputLog } from '../../../src/sim/replay';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import { ReplayStore } from '../../../src/storage/replay-store';

const STORE_BYTES = 2 * 1024 * 1024, RESERVE_BYTES = 512 * 1024;
const utf8 = (s: string): number => new TextEncoder().encode(s).length;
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

/** A 10-minute match at 60 Hz where both sides change dragX and axis on every tick (random walk on the sampling grid). */
function touchMatch(ticks = 36_000): InputLog {
  const rng = seededRng(5);
  let dx = 200, ax = 0, dy = 600, ay = 0;
  const walk = (v: number, step: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v + Math.round((rng.next() - 0.5) * 2 * step)));
  const frames = Array.from({ length: ticks }, (): [InputFrame, InputFrame] => {
    dx = walk(dx, 15, 0, 800); ax = walk(ax, 40, -1024, 1024); dy = walk(dy, 15, 0, 800); ay = walk(ay, 40, -1024, 1024);
    const f = (dragX: number, axis: number, n: number): InputFrame => ({ left: false, right: false, axis: axis / 1024, jump: n % 7 === 0, jumpPressed: n % 97 === 0, dragX });
    return [f(dx, ax, ticks), f(dy, ay, ticks + 1)];
  });
  return { seed: 9, rules: { simVersion: 5, mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, frames };
}
const metaOf = (id: string, finalChecksum: number): Parameters<typeof encodeReplay>[1] => ({
  id, createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
  faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']],
  ballStyle: 0, build: 'x', marks: [], finalChecksum, score: [15, 8], sets: [1, 0] });

describe('bounded replay persistence', () => {
  it('lists a 10-minute match whose dragX and axis change every tick, bit-exact', () => {
    const { kv } = storage(), store = new ReplayStore(kv), log = touchMatch();
    const cfg = configFromRules(log.rules), rng = seededRng(log.seed), m = newMatchState([['a', 'b'], ['c', 'd']], ['A', 'B']);
    restartMatch(m, cfg, rng);
    for (const frame of log.frames) stepMatch(m, cfg, frame, rng);
    const doc: ReplayDoc = encodeReplay({ ...log, initialFrame: 0 }, metaOf('1', checksumMatch(m)));
    expect(utf8(JSON.stringify(doc))).toBeLessThanOrEqual(REPLAY_BODY_BYTES);
    expect(store.save(doc)).toBe(true);
    const back = store.load('1')!;
    expect(decodeReplay(back)).toEqual({ ...log, initialFrame: 0 });
    expect(checksumMatch(replayMatch(decodeReplay(back)))).toBe(checksumMatch(m));
  });

  it('refuses a recording beyond the per-document cap without consuming storage', () => {
    const { kv, values } = storage(), store = new ReplayStore(kv);
    const doc = encodeReplay({ ...touchMatch(100_000), initialFrame: 0 }, metaOf('1', 0));
    expect(utf8(JSON.stringify(doc))).toBeGreaterThan(REPLAY_BODY_BYTES);
    expect(store.save(doc)).toBe(false);
    expect(values.size).toBe(0);
  });

  it('refuses a body the server would refuse: UTF-8 bytes against the shared limit', () => {
    const { kv, values } = storage(), store = new ReplayStore(kv);
    const doc = fixture('1', 0);
    doc.build = 'é'.repeat(300_000);
    const body = JSON.stringify(doc);
    expect(body.length * 2).toBeLessThan(1024 * 1024);
    expect(utf8(body)).toBeGreaterThan(REPLAY_BODY_BYTES);
    expect(store.save(doc)).toBe(false);
    expect(values.size).toBe(0);
  });

  it('keeps the densest 10 minutes of four people (#3000), also through the next save: such a replay never uploads', () => {
    const r = seededRng(7), frame = () => fromFlags(Math.floor(r.next() * 16), quantAxis(r.next() * 2 - 1), null);
    const frames = Array.from({ length: 36_000 }, () => [frame(), frame(), frame(), frame()] as unknown as PlaceFrames);
    const team = (id: string, more = 0) => ({ ...encodeReplay({ seed: 1, rules: { mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, moves: 1, team: { v: 1, bots: [false, false, false, false] } }, frames }, metaOf(id, 0)), build: 'x'.repeat(more + 1) });
    const { kv } = storage(), store = new ReplayStore(kv), doc = team('1');
    expect(utf8(JSON.stringify(doc))).toBeGreaterThan(REPLAY_BODY_BYTES);
    expect(store.save(doc)).toBe(true);
    expect(store.save(fixture('2'))).toBe(true);
    expect(store.list().map(d => d.id)).toEqual(['2', '1']);
    expect(store.load('1')).toEqual(doc);
    expect(store.save(team('3', 200_000))).toBe(false);   // it still has a limit
  });

  it('clears a stale reserve filler left by a crash', () => {
    const { kv, values } = storage();
    values.set(KEYS.replaysReserve, ' '.repeat(1000));
    new ReplayStore(kv);
    expect(values.has(KEYS.replaysReserve)).toBe(false);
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
    const stats = await repo.loadStats('p'); stats.gold = 123; stats.goldEarned = 123; stats.xp = 456;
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

it('preserves pending bodies if a later match exceeds browser quota or its pending write fails', () => {
  const { kv, values } = storage(), store = new ReplayStore(kv);
  for (let i = 1; i <= 6; i++) expect(store.save(fixture(String(i)), 'account')).toBe(true);
  const set = kv.set;
  kv.set = (key, value) => { if (key === KEYS.replay('7') || key === KEYS.replaysPending && value.includes('8')) throw new Error('quota'); set(key, value); };
  expect(store.save(fixture('7'), 'account')).toBe(false);
  expect(store.save(fixture('8'), 'account')).toBe(false);
  expect(store.list()).toHaveLength(6); expect(store.pending('account')).toHaveLength(6);
  expect(values.has(KEYS.replay('1'))).toBe(true);
});

it('returns to the byte budget after pending uploads clear', () => {
  const { kv, values } = storage(), store = new ReplayStore(kv);
  for (let i = 1; i <= 6; i++) expect(store.save(fixture(String(i), 230_000), 'account')).toBe(true);
  expect(store.list()).toHaveLength(6);
  for (let i = 1; i <= 6; i++) store.clearPending(String(i));
  store.trim(); expect(size(values)).toBeLessThanOrEqual(STORE_BYTES);
});

describe('ReplayStore start-up sweep', () => {
  const kvOf = (values: Map<string, string>): KeyValueStore => ({
    keys: () => [...values.keys()], get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); },
  });
  it('removes replay bodies no index entry references and keeps the indexed ones', () => {
    const values = new Map<string, string>();
    expect(new ReplayStore(kvOf(values)).save(fixture('1'))).toBe(true);
    values.set(KEYS.replay('lost'), JSON.stringify(fixture('2'))); // an id another tab's index write dropped
    values.set('bv.other', 'x');
    const store = new ReplayStore(kvOf(values));
    expect(values.has(KEYS.replay('lost'))).toBe(false);
    expect(values.has('bv.other')).toBe(true);
    expect(store.list().map(d => d.id)).toEqual(['1']);
  });
  it('keeps every body when the index itself is unreadable', () => {
    const values = new Map<string, string>([[KEYS.replays, '{not json'], [KEYS.replay('kept'), '{}']]);
    new ReplayStore(kvOf(values));
    expect(values.has(KEYS.replay('kept'))).toBe(true);
  });
  it('does nothing when the store cannot list keys', () => {
    const values = new Map<string, string>([[KEYS.replay('lost'), '{}']]);
    new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
    expect(values.has(KEYS.replay('lost'))).toBe(true);
  });
});

describe('ReplayStore with two tabs on one backing store (#879)', () => {
  /** Tab A's storage runs the hooked function once, right after A wrote a replay body, as if another tab ran in between. */
  function twoTabs() {
    const { kv, values } = storage(), shared: KeyValueStore = { ...kv, keys: () => [...values.keys()] };
    let during: (() => void) | null = null;
    const tabA: KeyValueStore = { ...shared, set: (k, v) => { shared.set(k, v); if (k.startsWith(KEYS.replay('')) && during) { const run = during; during = null; run(); } } };
    return { values, shared, a: new ReplayStore(tabA), b: new ReplayStore(shared), hook(fn: () => void) { during = fn; } };
  }

  it('keeps the id another tab saved while this tab was saving', () => {
    const t = twoTabs();
    t.hook(() => { expect(t.b.save(fixture('2'))).toBe(true); });
    expect(t.a.save(fixture('1'))).toBe(true);
    expect(JSON.parse(t.values.get(KEYS.replays)!).sort()).toEqual(['1', '2']);
    expect(t.b.list().map(d => d.id).sort()).toEqual(['1', '2']);
  });

  it('does not bring back an id another tab removed', () => {
    const t = twoTabs();
    expect(t.b.save(fixture('1'))).toBe(true);
    t.hook(() => { t.b.remove('1'); });
    expect(t.a.save(fixture('2'))).toBe(true);
    expect(JSON.parse(t.values.get(KEYS.replays)!)).toEqual(['2']);
  });

  it('lists the id before its body exists, so a tab that starts meanwhile keeps the body', () => {
    const t = twoTabs();
    t.hook(() => { new ReplayStore(t.shared); }); // the start-up sweep of a third tab
    expect(t.a.save(fixture('1'))).toBe(true);
    expect(t.a.list().map(d => d.id)).toEqual(['1']);
  });
});
