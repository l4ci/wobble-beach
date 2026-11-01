import { KvRepository } from './kv-repository';

export class MemoryRepository extends KvRepository {
  private readonly map: Map<string, string>;

  constructor(genId: () => string) {
    const map = new Map<string, string>();
    super({ get: (k) => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: (k) => { map.delete(k); } }, genId);
    this.map = map;
  }

  dump(): Record<string, string> { return Object.fromEntries(this.map); }
}
