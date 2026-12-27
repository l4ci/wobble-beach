import { describe, expect, it } from 'vitest';
import { createRankedModeMemory } from '../../../src/app/ranked-mode';
import { KEYS } from '../../../src/storage/keys';

const kvOf = (stored: string | null, broken = false) => {
  const map = new Map<string, string>(stored === null ? [] : [[KEYS.rankedMode, stored]]);
  const fail = (): never => { throw new Error('storage is off'); };
  return { map, kv: broken ? { get: fail, set: fail } : { get: (k: string) => map.get(k) ?? null, set: (k: string, v: string) => { map.set(k, v); } } };
};
describe('2926 the ranked mode played last', () => {
  it('is none on a new device, and survives a reload once a match started', () => {
    const { kv } = kvOf(null), memory = createRankedModeMemory(kv);
    expect(memory.last()).toBeNull();
    memory.played('turbo');
    expect([memory.last(), createRankedModeMemory(kv).last()]).toEqual(['turbo', 'turbo']);
  });
  it('ignores a value it does not know, and works without storage', () => {
    expect(createRankedModeMemory(kvOf('blitz').kv).last()).toBeNull();
    const memory = createRankedModeMemory(kvOf(null, true).kv);
    memory.played('turbo');
    expect(memory.last()).toBe('turbo');
  });
});
