import { KvRepository } from './kv-repository';

export class LocalStorageRepository extends KvRepository {
  /** `getStorage` is resolved per access inside the base class's try/catch: reading `localStorage` itself can throw (blocked site storage, sandboxed iframes). */
  constructor(genId: () => string, getStorage: () => Storage = () => globalThis.localStorage) {
    super({ get: (k) => getStorage().getItem(k), set: (k, v) => getStorage().setItem(k, v), remove: (k) => getStorage().removeItem(k) }, genId);
  }
}
