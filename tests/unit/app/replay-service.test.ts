import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import type { ReplayDoc } from '../../../src/storage/replay-codec';

const servicePath = '../../../src/app/replay-service';
const serviceModule = await import(servicePath).catch(() => ({})) as Partial<typeof import('../../../src/app/replay-service')>;
const codecPath = '../../../src/storage/replay-codec';
const codec = await import(codecPath).catch(() => ({})) as Partial<typeof import('../../../src/storage/replay-codec')>;
const storePath = '../../../src/storage/replay-store';
const storeModule = await import(storePath).catch(() => ({})) as Partial<typeof import('../../../src/storage/replay-store')>;

it('exposes a replay service', () => { expect(serviceModule.ReplayService).toBeTypeOf('function'); });
it('keeps the newest five matches across service recreation and removes the old body', () => {
  const values = new Map<string, string>();
  const kv = { get: (k: string) => values.get(k) ?? null, set: (k: string, v: string) => { values.set(k, v); }, remove: (k: string) => { values.delete(k); } };
  const store = new storeModule.ReplayStore!(kv);
  const service = new serviceModule.ReplayService!(store);
  for (let i = 1; i <= 6; i++) {
    const doc = codec.encodeReplay!({ seed: i, rules: { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, frames: [] },
      { id: String(i), createdAt: i, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
        faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']],
        ballStyle: 0, build: 'test', marks: [], finalChecksum: i, score: [15, 8], sets: [1, 0] });
    expect(service.onMatchEnd(doc)).toBe(true);
  }
  expect(new serviceModule.ReplayService!(new storeModule.ReplayStore!(kv)).list().map(d => d.id)).toEqual(['6', '5', '4', '3', '2']);
  expect(values.has('bv.replay:1')).toBe(false);
});

it('dates completion at save time so the just-finished match sorts first', () => {
  const values = new Map<string, string>();
  const store = new storeModule.ReplayStore!({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
  let now = 100;
  const Service = serviceModule.ReplayService!;
  const service = new Service(store, () => now);
  const make = (id: string, createdAt: number) => codec.encodeReplay!({ seed: 1, rules: { mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, frames: [] }, {
    id, createdAt, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']],
    ballStyle: 0, build: 'test', marks: [], finalChecksum: 0, score: [15, 8], sets: [1, 0],
  });
  service.onMatchEnd(make('short', 50));
  now = 200;
  service.onMatchEnd(make('long', 10));
  expect(service.list().map(d => [d.id, d.createdAt])).toEqual([['long', 200], ['short', 100]]);
});

it('flags a refused save until the next save succeeds', () => {
  const values = new Map<string, string>();
  const store = new storeModule.ReplayStore!({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
  const service = new serviceModule.ReplayService!(store);
  const make = (id: string, build = 'test') => codec.encodeReplay!({ seed: 1, rules: { mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, frames: [] }, {
    id, createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']],
    ballStyle: 0, build, marks: [], finalChecksum: 0, score: [15, 8], sets: [1, 0],
  });
  expect(service.refused).toBe(false);
  expect(service.onMatchEnd(make('big', 'x'.repeat(600_000)))).toBe(false);
  expect(service.refused).toBe(true);
  expect(service.onMatchEnd(make('ok'))).toBe(true);
  expect(service.refused).toBe(false);
});

describe('verify and remove (#381)', () => {
  const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
  const rules = { mode: '2p' as const, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const };
  function setup() {
    const values = new Map<string, string>();
    const store = new storeModule.ReplayStore!({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
    const service = new serviceModule.ReplayService!(store);
    const frames = Array.from({ length: 30 }, () => [idle, idle] as [typeof idle, typeof idle]);
    const make = (id: string, over: { build?: string; finalChecksum?: number } = {}) => {
      const log = { seed: 5, rules, frames };
      return codec.encodeReplay!(log, { id, createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
        faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']],
        ballStyle: 0, build: over.build ?? 'test', marks: [], score: [0, 0], sets: [0, 0],
        finalChecksum: over.finalChecksum ?? checksumMatch(replayMatch(log)) });
    };
    return { service, store, make };
  }
  it('accepts a doc whose re-simulation reaches its checksum, whatever the build stamp', () => {
    const { service, make } = setup();
    expect(service.verify!(make('a'))).toBe('ok');
    expect(service.verify!(make('b', { build: 'older-build' }))).toBe('ok');
  });
  it('reports a checksum mismatch and an invalid doc without throwing', () => {
    const { service, make } = setup();
    expect(service.verify!(make('a', { finalChecksum: 1 }))).toBe('checksum');
    expect(service.verify!({ ...make('a'), seed: undefined } as unknown as ReplayDoc)).toBe('invalid');
    expect(service.verify!({ ...make('a'), body: '=*99' })).toBe('invalid');
    expect(service.verify!(null as unknown as ReplayDoc)).toBe('invalid');
  });
  it('removes an entry from the list and the store', () => {
    const { service, store, make } = setup();
    service.onMatchEnd(make('a')); service.onMatchEnd(make('b'));
    expect(service.remove!('a')).toBe(true);
    expect(service.list().map(d => d.id)).toEqual(['b']);
    expect(store.load('a')).toBeNull();
  });
});

it('hands out the last finished match of this device as stored, and none when the store refused it (#3096)', () => {
  const values = new Map<string, string>();
  const store = new storeModule.ReplayStore!({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
  const service = new serviceModule.ReplayService!(store, () => 7);
  expect(service.lastOnDevice()).toBeNull();
  const doc = codec.encodeReplay!({ seed: 1, rules: { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, frames: [] },
    { id: 'last', createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
      faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']],
      ballStyle: 0, build: 'test', marks: [], finalChecksum: 1, score: [15, 8], sets: [1, 0] });
  expect(service.onMatchEnd(doc)).toBe(true);
  expect(service.lastOnDevice()).toEqual(JSON.parse(values.get('bv.replay:last')!));
  expect(service.onMatchEnd({ ...doc, id: 'huge', body: 'x'.repeat(600_000) })).toBe(false);
  expect(service.lastOnDevice()).toBeNull();
});
