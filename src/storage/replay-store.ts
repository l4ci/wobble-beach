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
const bytes = (key: string, value: string): number => 2 * (key.length + value.length);

/** Device-local replay bodies and a small id index, independent of profile sync. */
export class ReplayStore {
  constructor(private readonly kv: KeyValueStore) {
    // A crash between the reserve write and its release would leave a stale filler.
    try { kv.remove(RESERVE_KEY); } catch { /* storage may be disabled */ }
  }

  private ids(): string[] {
    try {
      const ids: unknown = JSON.parse(this.kv.get(KEYS.replays) ?? '[]');
      return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === 'string'))] : [];
    } catch { return []; }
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

  save(doc: ReplayDoc): boolean {
    let ids: string[] = [];
    try {
      if (!validateReplayDoc(doc)) return false;
      const body = JSON.stringify(doc), key = KEYS.replay(doc.id);
      if (bytes(key, body) > MAX_DOC_BYTES) return false;
      const sizes = new Map<string, number>();
      for (const id of this.ids()) {
        const raw = this.kv.get(KEYS.replay(id));
        if (id !== doc.id && raw !== null && bytes(KEYS.replay(id), raw) <= MAX_DOC_BYTES && this.load(id)) {
          ids.push(id); sizes.set(id, bytes(KEYS.replay(id), raw));
        } else this.kv.remove(KEYS.replay(id));
      }
      const evictOldest = (): void => { this.kv.remove(KEYS.replay(ids.pop()!)); };
      const total = (): number => bytes(key, body) + bytes(KEYS.replays, JSON.stringify([doc.id, ...ids]))
        + ids.reduce((n, id) => n + sizes.get(id)!, 0);
      // Remove bodies and shrink the index before attempting the new write.
      while (ids.length >= MAX_ENTRIES || total() > MAX_STORE_BYTES) evictOldest();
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
          if (!ids.length) return false;
          evictOldest();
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
      return true;
    } catch { return false; }
  }
}
