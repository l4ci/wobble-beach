import { KvRepository, type KeyValueStore } from './kv-repository';

export class MemoryRepository extends KvRepository {
  private readonly map: Map<string, string>;

  /** `kv` replaces the internal map (contract tests inject a failing store); `dump()` then returns {}. */
  constructor(genId: () => string, kv?: KeyValueStore) {
    const map = new Map<string, string>();
    super(kv ?? { get: (k) => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: (k) => { map.delete(k); } }, genId);
    this.map = map;
  }

  dump(): Record<string, string> { return Object.fromEntries(this.map); }
}
