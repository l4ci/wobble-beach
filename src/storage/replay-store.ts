import type { KeyValueStore } from './kv-repository';
import { KEYS } from './keys';
import { validateReplayDoc, type ReplayDoc } from './replay-codec';

// UTF-16 bytes, including keys/index: keep replay storage well below the origin quota.
// Measured: a 10-minute (36,000 tick) match where both sides change dragX and axis every tick
// (random walk, the densest input) is about 859 KB; one moving side or a calmer hand is about half.
const MAX_DOC_BYTES = 1024 * 1024;
const MAX_STORE_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 5;
const RESERVE_KEY = KEYS.replaysReserve;
// Hold this while writing, then release it for subsequent profile/settings saves.
const PROFILE_RESERVE = ' '.repeat(512 * 1024 / 2);
const lastEvictable = (ids: string[], owners: Record<string, string>): number => {
  for (let i = ids.length - 1; i >= 0; i--) if (!Object.prototype.hasOwnProperty.call(owners, ids[i])) return i;
  return -1;
};
const bytes = (key: string, value: string): number => 2 * (key.length + value.length);

/** Device-local replay bodies and a small id index, independent of profile sync. */
export class ReplayStore {
  constructor(private readonly kv: KeyValueStore) {
    // A crash between the reserve write and its release would leave a stale filler.
    try { kv.remove(RESERVE_KEY); } catch { /* storage may be disabled */ }
    this.sweep();
  }

  /** Remove bodies the index no longer lists (a lost cross-tab index write, a crash). Unindexed bodies are unreachable. */
  private sweep(): void {
    try {
      // An unreadable index says nothing about which bodies are lost: never sweep on it.
      const raw = this.kv.get(KEYS.replays);
      if (raw !== null && !Array.isArray(JSON.parse(raw))) return;
      const listed = new Set(this.ids()), prefix = KEYS.replay('');
      for (const key of this.kv.keys?.() ?? []) if (key.startsWith(prefix) && !listed.has(key.slice(prefix.length))) this.kv.remove(key);
    } catch { /* storage may be disabled */ }
  }

  private ids(): string[] {
    try {
      const ids: unknown = JSON.parse(this.kv.get(KEYS.replays) ?? '[]');
      return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === 'string'))] : [];
    } catch { return []; }
  }

  private pendingOwners(): Record<string, string> {
    try {
      const value: unknown = JSON.parse(this.kv.get(KEYS.replaysPending) ?? '{}');
      return value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).filter(([, owner]) => typeof owner === 'string')) : {};
    } catch { return {}; }
  }

  pending(accountId: string): string[] {
    return Object.entries(this.pendingOwners()).filter(([, owner]) => owner === accountId).map(([id]) => id);
  }

  private writePending(owners: Record<string, string>): void {
    if (Object.keys(owners).length) this.kv.set(KEYS.replaysPending, JSON.stringify(owners));
    else this.kv.remove(KEYS.replaysPending);
  }

  clearPending(id: string): void {
    const owners = this.pendingOwners(); delete owners[id]; this.writePending(owners);
  }

  /** After successful uploads, return to the normal five-entry device cache. */
  trim(): void {
    const owners = this.pendingOwners(), ids = this.ids();
    const total = (): number => bytes(KEYS.replays, JSON.stringify(ids))
      + ids.reduce((sum, id) => sum + bytes(KEYS.replay(id), this.kv.get(KEYS.replay(id)) ?? ''), 0);
    while (ids.length > MAX_ENTRIES || total() > MAX_STORE_BYTES) {
      const index = lastEvictable(ids, owners);
      if (index < 0) break;
      this.kv.remove(KEYS.replay(ids.splice(index, 1)[0]));
    }
    this.writeIds(ids);
  }

  list(): ReplayDoc[] {
    return this.ids().flatMap(id => { const doc = this.load(id); return doc ? [doc] : []; })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  load(id: string): ReplayDoc | null {
    try {
      const doc: unknown = JSON.parse(this.kv.get(KEYS.replay(id)) ?? 'null');
      return validateReplayDoc(doc) && doc.id === id ? doc : null;
    } catch { return null; }
  }

  private writeIds(ids: string[]): void {
    if (ids.length) this.kv.set(KEYS.replays, JSON.stringify(ids));
    else this.kv.remove(KEYS.replays);
  }

  save(doc: ReplayDoc, accountId?: string): boolean {
    let ids: string[] = [];
    try {
      if (!validateReplayDoc(doc)) return false;
      const body = JSON.stringify(doc), key = KEYS.replay(doc.id);
      if (bytes(key, body) > MAX_DOC_BYTES) return false;
      const owners = this.pendingOwners();
      // Protect the new upload before a seventh match can evict an earlier pending body.
      if (accountId) {
        Object.defineProperty(owners, doc.id, { value: accountId, enumerable: true, configurable: true });
        try { this.writePending(owners); } catch { return false; }
      }
      const sizes = new Map<string, number>();
      for (const id of this.ids()) {
        const raw = this.kv.get(KEYS.replay(id));
        if (id !== doc.id && raw !== null && bytes(KEYS.replay(id), raw) <= MAX_DOC_BYTES && this.load(id)) {
          ids.push(id); sizes.set(id, bytes(KEYS.replay(id), raw));
        } else this.kv.remove(KEYS.replay(id));
      }
      const evictOldest = (): boolean => {
        const index = lastEvictable(ids, owners);
        if (index < 0) return false;
        this.kv.remove(KEYS.replay(ids.splice(index, 1)[0])); return true;
      };
      const total = (): number => bytes(key, body) + bytes(KEYS.replays, JSON.stringify([doc.id, ...ids]))
        + ids.reduce((n, id) => n + sizes.get(id)!, 0);
      // Remove bodies and shrink the index before attempting the new write.
      while (ids.length >= MAX_ENTRIES || total() > MAX_STORE_BYTES) {
        if (!evictOldest()) {
          // Pending bodies can exceed the normal replay budget, subject to browser quota.
          if (!accountId) { this.writeIds(ids); return false; }
          break;
        }
      }
      this.writeIds(ids);
      for (;;) {
        try {
          this.kv.set(RESERVE_KEY, PROFILE_RESERVE);
          this.kv.set(key, body);
          this.writeIds([doc.id, ...ids]);
          return true;
        } catch {
          this.kv.remove(key); // also removes a replacement whose body write failed
          this.writeIds(ids);
          if (!evictOldest()) { this.clearPending(doc.id); return false; }
          this.writeIds(ids);
        } finally {
          this.kv.remove(RESERVE_KEY);
        }
      }
    } catch {
      // A store can fail for reasons beyond quota. Never leave a newly orphaned body
      // or an index pointing at a failed replacement; profile persistence is separate.
      try {
        this.kv.remove(KEYS.replay(doc.id));
        this.clearPending(doc.id);
        this.writeIds(ids);
      } catch {
        try {
          this.kv.remove(KEYS.replays);
          for (const id of ids) this.kv.remove(KEYS.replay(id));
        } catch { /* blocked storage cannot be repaired; report failure to the host */ }
      }
      return false;
    } finally {
      try { this.kv.remove(RESERVE_KEY); } catch { /* storage may be disabled */ }
    }
  }

  remove(id: string): boolean {
    try {
      this.kv.set(KEYS.replays, JSON.stringify(this.ids().filter(stored => stored !== id)));
      this.kv.remove(KEYS.replay(id));
      this.clearPending(id);
      return true;
    } catch { return false; }
  }
}
