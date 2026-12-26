import { isRankedMode, type RankedMode } from '@wobble/shared/protocol';
import { KEYS } from '../storage/keys';
import type { KeyValueStore } from '../storage/kv-repository';

/** The ranked mode this device played last (#2926): the first leaderboard tab, and the rank the Ranked tile shows. It never starts a search. */
export interface RankedModeMemory {
  /** Null before the first ranked match on this device. */
  last(): RankedMode | null;
  played(mode: RankedMode): void;
}
export function createRankedModeMemory(kv: Pick<KeyValueStore, 'get' | 'set'>): RankedModeMemory {
  const read = (): RankedMode | null => { try { const v = kv.get(KEYS.rankedMode); return isRankedMode(v) ? v : null; } catch { return null; } };
  let last = read();
  return {
    last: () => last,
    played(mode) {
      last = mode;
      try { kv.set(KEYS.rankedMode, mode); } catch { /* storage full or off: this tab still remembers it */ }
    },
  };
}
