import type { AuthStore } from '../src/auth-store';
import type { AccountDeletionStore } from '../src/deletion-store';
import { memoryWorld } from '../src/memory-world';
import { authStoreContract } from './auth-store-contract';

const deletions = new WeakMap<AuthStore, AccountDeletionStore>();
authStoreContract('memory', async draw => {
  const { store, auth } = memoryWorld(undefined, undefined, undefined, undefined, draw);
  deletions.set(auth, store.deletions);
  return auth;
}, auth => deletions.get(auth)!);
