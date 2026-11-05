import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { InputLog } from '../../../src/sim/replay';
import type { ReplayMeta } from '../../../src/storage/replay-codec';

const codecPath = '../../../src/storage/replay-codec';
const codec = await import(codecPath).catch(() => ({})) as Partial<typeof import('../../../src/storage/replay-codec')>;
const storePath = '../../../src/storage/replay-store';
const storeModule = await import(storePath).catch(() => ({})) as Partial<typeof import('../../../src/storage/replay-store')>;

export function replayMeta(id = 'r1', createdAt = 1): ReplayMeta {
  return { id, createdAt, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }],
    colors: [['#a', '#b'], ['#c', '#d']], ballStyle: 0, build: 'test', marks: [{ tick: 3, side: 0, score: [1, 0] }],
    finalChecksum: 123, score: [15, 8], sets: [1, 0] };
}
export function replayLog(): InputLog {
  const a = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
  const b = { ...a, axis: 0.123456789, dragX: 123.456789 };
  return { seed: 7, rules: { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 },
    frames: [[a, a], [{ ...a }, { ...a }], [b, a]] };
}

describe('replay codec', () => {
  it('exports its persistence seam', () => {
    expect(codec.encodeReplay).toBeTypeOf('function');
    expect(storeModule.ReplayStore).toBeTypeOf('function');
  });
  it('compresses identical frame pairs losslessly and isolates mutable data', () => {
    const log = replayLog();
    const doc = codec.encodeReplay!(log, replayMeta());
    expect(doc.length).toBe(3);
    expect(doc.runs.map(r => r.count)).toEqual([2, 1]);
    expect(codec.decodeReplay!(JSON.parse(JSON.stringify(doc)))).toEqual(log);
    doc.rules.custom.points = 25;
    expect(log.rules.custom.points).toBe(15);
  });
  it('rejects malformed metadata, rules and incomplete or oversized runs', () => {
    const doc = codec.encodeReplay!(replayLog(), replayMeta());
    expect(codec.validateReplayDoc!(doc)).toBe(true);
    for (const bad of [null, { ...doc, version: 2 }, { ...doc, seed: undefined }, { ...doc, names: ['A'] },
      { ...doc, rules: { ...doc.rules, custom: {} } }, { ...doc, length: 4 },
      { ...doc, runs: [{ ...doc.runs[0], count: 100 }] },
      { ...doc, runs: [{ ...doc.runs[0], count: 0 }] }]) {
      expect(codec.validateReplayDoc!(bad)).toBe(false);
      expect(() => codec.decodeReplay!(bad as typeof doc)).toThrow();
    }
  });
  it('stores detached documents, lists newest first and survives corrupt data', () => {
    const values = new Map<string, string>();
    const kv = { get: (k: string) => values.get(k) ?? null, set: (k: string, v: string) => { values.set(k, v); }, remove: (k: string) => { values.delete(k); } };
    const store = new storeModule.ReplayStore!(kv);
    expect(store.save(codec.encodeReplay!(replayLog(), replayMeta('old', 1)))).toBe(true);
    expect(store.save(codec.encodeReplay!(replayLog(), replayMeta('new', 2)))).toBe(true);
    expect(store.list().map(d => d.id)).toEqual(['new', 'old']);
    values.set('bv.replay:new', '{broken');
    expect(store.load('new')).toBeNull();
    expect(store.list().map(d => d.id)).toEqual(['old']);
    expect(store.remove('old')).toBe(true);
    expect(store.load('old')).toBeNull();
  });
  it('reports quota failures without throwing', () => {
    const store = new storeModule.ReplayStore!({ get: () => null, set: () => { throw new Error('quota'); }, remove: () => {} });
    expect(store.save(codec.encodeReplay!(replayLog(), replayMeta()))).toBe(false);
  });
});
