import { memoryAuthState, type AuthStore } from './auth-store';
import type { TagDraw } from './account-numbers';
import type { MatchConfig } from './config';
import { memoryLedgerStore } from './ledger';
import { memoryStore, type MemoryDocStore, type MemoryStoreOptions } from './memory-store';

export interface MemoryWorld { store: MemoryDocStore; auth: AuthStore }

/** Auth and documents share session checks, deletion fencing and device counts before any route is registered. */
export function memoryWorld(
  now: () => number = Date.now,
  ledger = memoryLedgerStore(),
  opts: MemoryStoreOptions = {},
  config: Pick<MatchConfig, 'economyLive'> = { economyLive: false },
  drawTag?: TagDraw,
): MemoryWorld {
  const state = memoryAuthState(id => store.admin.linkedDevices(id), drawTag);
  const store: MemoryDocStore = memoryStore(now, ledger, opts, config, state);
  return { store, auth: state.auth };
}
