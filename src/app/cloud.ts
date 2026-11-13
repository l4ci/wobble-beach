import { guestCloudHeld, markCloudDisabled, readAccountRoot } from '../storage/account-repository';
import { KEYS } from '../storage/keys';
import type { KeyValueStore, KvRepository } from '../storage/kv-repository';
import type { LockableSaveRepository } from '../storage/repository';
import { SyncingRepository } from '../storage/syncing-repository';
import { createTokenSource, fetchTransport } from './cloud-transport';

/** What the page needs from the browser to share one origin's storage between tabs: one network owner. */
export interface TabCoordinator {
  /** Calls `run` once this page is the only one allowed to sync, and keeps that right until the page closes. Other pages queue. */
  whenOwner(run: () => void): void;
  /** Calls `fn` whenever another page wrote the sync state (a save marked something to push). */
  onForeignWrite(fn: () => void): void;
  /** Runs `fn` while no other page of this origin runs one: the lock around every read-modify-write of the shared storage. */
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
}
export interface CloudDeps {
  origin: string; kv: KeyValueStore; fetch: typeof fetch; tabs: TabCoordinator;
  clock(): number; schedule(ms: number, fn: () => void): void;
  /** Called once per transition into the failing state. */
  onFailing(): void;
}
export interface Cloud { repo: LockableSaveRepository; start(): Promise<void>; pause(): Promise<void> }

/**
 * `deps === null` (no API origin configured): the local repository, unchanged.
 *
 * Every tab wraps the shared localStorage in its own repository, and saves from any tab mark documents in `bv.sync`
 * (merged, never replaced, see SyncingRepository). Only the tab that holds the owner right talks to the server: it
 * registers the device, seeds, pulls, pushes and adopts. The others stay local and are picked up by the owner through
 * the storage event; when the owner closes, the next queued tab takes over from the stored state. Every read-modify-write
 * of the shared storage (saves, adoption, acknowledgement, seed, reset) runs under one browser-wide lock, so no two tabs
 * interleave them.
 */
export function setupCloud(local: KvRepository, deps: CloudDeps | null): Cloud {
  if (!deps) return { repo: local, start: async () => {}, pause: async () => {} };
  const { origin, kv, tabs } = deps;
  /** Set once below: the repository needs the transport, which needs `paused`, so `paused` reads it through this. */
  let created: SyncingRepository | undefined;
  /** Suspended for this page, or a guest hold in the shared storage: no request leaves, no response is adopted. */
  const paused = (): boolean => created?.suspended === true || guestCloudHeld(kv);
  const guardedFetch: typeof fetch = (...args) => {
    if (paused()) return Promise.reject(new Error('guest cloud paused'));
    const requestScope = readAccountRoot(kv);
    return deps.fetch(...args).then(async response => {
      if (response.status === 410) {
        repo.suspend();
        await tabs.exclusive(async () => { const current = readAccountRoot(kv); if (current.scope === requestScope.scope && current.epoch === requestScope.epoch) markCloudDisabled(kv); });
        return response;
      }
      if (paused()) throw new Error('guest cloud paused');
      return response;
    });
  };
  const transport = fetchTransport(origin, createTokenSource(origin, kv, guardedFetch), guardedFetch);
  const repo = created = new SyncingRepository(local, kv, transport, { clock: deps.clock, schedule: deps.schedule, exclusive: tabs.exclusive, canAdopt: () => !guestCloudHeld(kv) }, s => { if (s.kind === 'failing') deps.onFailing(); });
  repo.pause();
  tabs.onForeignWrite(() => { void repo.refresh(); });
  const takeOver = async (): Promise<void> => {
    try {
      if (paused()) return;
      // A sync state without a device secret belongs to a device the server no longer knows (or never did): start over.
      if (kv.get(KEYS.syncToken) === null && kv.get(KEYS.sync) !== null) await repo.reset();
      await repo.resume();
      if (paused()) { repo.pause(); return; }
      await repo.start();
    } catch { /* unreadable store: this page stays local-only */ }
  };
  return { repo, start: () => new Promise<void>(done => tabs.whenOwner(() => { void takeOver().finally(done); })), pause: async () => { repo.suspend(); await repo.quiesce(); } };
}
