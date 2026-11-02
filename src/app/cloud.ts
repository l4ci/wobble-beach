import { KEYS } from '../storage/keys';
import type { KeyValueStore } from '../storage/kv-repository';
import type { SaveRepository } from '../storage/repository';
import { SyncingRepository } from '../storage/syncing-repository';
import { createTokenSource, fetchTransport } from './cloud-transport';

export interface CloudDeps {
  origin: string; kv: KeyValueStore; fetch: typeof fetch;
  clock(): number; schedule(ms: number, fn: () => void): void;
  /** Called once per transition into the failing state. */
  onFailing(): void;
}
export interface Cloud { repo: SaveRepository; start(): Promise<void> }

/** `deps === null` (no API origin configured): the local repository, unchanged. */
export function setupCloud(local: SaveRepository, deps: CloudDeps | null): Cloud {
  if (!deps) return { repo: local, start: async () => {} };
  const { origin, kv } = deps;
  // A sync state without a device secret belongs to a device the server no longer knows (or never did): start over.
  try { if (kv.get(KEYS.syncToken) === null && kv.get(KEYS.sync) !== null) kv.remove(KEYS.sync); } catch { /* unreadable store: local-only behaviour */ }
  const transport = fetchTransport(origin, createTokenSource(origin, kv, deps.fetch), deps.fetch);
  const repo = new SyncingRepository(local, kv, transport, { clock: deps.clock, schedule: deps.schedule }, s => { if (s.kind === 'failing') deps.onFailing(); });
  return { repo, start: () => repo.start().catch(() => {}) };
}
