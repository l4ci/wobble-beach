import { KvRepository } from './kv-repository';

export class LocalStorageRepository extends KvRepository {
  constructor(genId: () => string, storage: Storage = globalThis.localStorage) {
    super({ get: (k) => storage.getItem(k), set: (k, v) => storage.setItem(k, v) }, genId);
  }
}
