import { KvRepository, type KeyValueStore } from './kv-repository';

/** `getStorage` is resolved per access: reading `localStorage` itself can throw (blocked site storage, sandboxed iframes). */
export function localStorageKv(getStorage: () => Storage = () => globalThis.localStorage): KeyValueStore {
  return { get: (k) => getStorage().getItem(k), set: (k, v) => getStorage().setItem(k, v), remove: (k) => getStorage().removeItem(k) };
}

export class LocalStorageRepository extends KvRepository {
  constructor(genId: () => string, getStorage: () => Storage = () => globalThis.localStorage, exclusive?: <T>(fn: () => Promise<T>) => Promise<T>) {
    super(localStorageKv(getStorage), genId, exclusive);
  }
}
