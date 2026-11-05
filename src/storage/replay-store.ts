import type { KeyValueStore } from './kv-repository';
import { KEYS } from './keys';
import { validateReplayDoc, type ReplayDoc } from './replay-codec';

/** Device-local replay bodies and a small id index, independent of profile sync. */
export class ReplayStore {
  constructor(private readonly kv: KeyValueStore) {}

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

  save(doc: ReplayDoc): boolean {
    if (!validateReplayDoc(doc)) return false;
    try {
      const ids = this.ids().filter(id => id !== doc.id);
      this.kv.set(KEYS.replay(doc.id), JSON.stringify(doc));
      this.kv.set(KEYS.replays, JSON.stringify([doc.id, ...ids]));
      return true;
    } catch { return false; }
  }

  remove(id: string): boolean {
    try {
      this.kv.set(KEYS.replays, JSON.stringify(this.ids().filter(stored => stored !== id)));
      this.kv.remove(KEYS.replay(id));
      return true;
    } catch { return false; }
  }
}
