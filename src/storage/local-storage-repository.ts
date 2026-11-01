import { KvRepository } from './kv-repository';

export class LocalStorageRepository extends KvRepository {
  constructor(storage: Storage = globalThis.localStorage, genId?: () => string) {
    super({ get: (k) => storage.getItem(k), set: (k, v) => storage.setItem(k, v) }, genId);
  }
}
