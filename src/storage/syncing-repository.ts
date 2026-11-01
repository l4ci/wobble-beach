import { KEYS } from './keys';
import type { KeyValueStore } from './kv-repository';
import type { SaveRepository, SaveResult } from './repository';
import { validateDoc } from './sync-docs';
import type { DocKey, PushResult, SyncDoc } from './sync-protocol';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from './types';

/** `status` is the HTTP status when the server answered; absent for network errors. */
export class TransportError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}
export interface SyncTransport { push(docs: SyncDoc[]): Promise<PushResult> }
/** Time and timers come from the host; `storage/` stays free of Date and setTimeout. */
export interface SyncEnv { clock(): number; schedule(ms: number, fn: () => void): void }
export type SyncStatus = { kind: 'failing' } | { kind: 'ok' };

/** One dirty document: `t` is its version (strictly increasing per repository instance), `del` marks a tombstone. */
interface Dirty { t: number; del?: true }

const BATCH_MS = 250;
const BACKOFF_BASE_MS = 1000;
const BACKOFF_MAX_MS = 5 * 60 * 1000;
const FAILING_AFTER = 5;
const DOC_KEY = /^(profile|stats|streak):/;

/**
 * Writes locally first (the inner repository is the source of truth), records what changed in an outbox under
 * `bv.sync`, and pushes the current local content of every dirty key. Push reads content at push time, so replay is
 * idempotent and order per document does not matter.
 */
export class SyncingRepository implements SaveRepository {
  private dirty = new Map<DocKey, Dirty>();
  private known: Map<string, string> | null = null; // profile id -> serialized profile, as of the last save/load
  private running: Promise<void> | null = null;
  private rerun = false;
  private armed = false;
  private failures = 0;
  private failing = false;
  private lastT = -Infinity;

  constructor(
    private readonly inner: SaveRepository,
    private readonly meta: KeyValueStore,
    private readonly transport: SyncTransport,
    private readonly env: SyncEnv,
    private readonly onStatus: (s: SyncStatus) => void = () => {},
  ) {
    this.readOutbox();
  }

  loadSettings(defaults?: Settings): Promise<Settings | null> { return this.inner.loadSettings(defaults); }
  loadTourPlayers(): Promise<TourPlayerSeed[] | null> { return this.inner.loadTourPlayers(); }
  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<SaveResult> { return this.inner.saveSettings(s, tourPlayers); }
  loadStats(profileId: string): Promise<ProfileStats> { return this.inner.loadStats(profileId); }
  loadStreak(level: number): Promise<Streak> { return this.inner.loadStreak(level); }

  async loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> {
    const r = await this.inner.loadProfiles();
    this.known = snapshot(r.profiles);
    return r;
  }

  async saveProfiles(profiles: Profile[], activeId: string | null): Promise<SaveResult> {
    const before = await this.knownProfiles();
    const r = await this.inner.saveProfiles(profiles, activeId);
    if (!r.ok) return r;
    const after = snapshot(profiles);
    const changed: { key: DocKey; del?: true }[] = [];
    for (const [id, raw] of after) if (before.get(id) !== raw) changed.push({ key: `profile:${id}` });
    for (const id of before.keys()) if (!after.has(id)) changed.push({ key: `profile:${id}`, del: true });
    this.known = after;
    this.mark(changed);
    return r;
  }

  async saveStats(profileId: string, s: ProfileStats): Promise<SaveResult> {
    const r = await this.inner.saveStats(profileId, s);
    if (r.ok) this.mark([{ key: `stats:${profileId}` }]);
    return r;
  }

  async deleteStats(profileId: string): Promise<SaveResult> {
    const r = await this.inner.deleteStats(profileId);
    if (r.ok) this.mark([{ key: `stats:${profileId}`, del: true }]);
    return r;
  }

  async saveStreak(level: number, s: Streak): Promise<SaveResult> {
    const r = await this.inner.saveStreak(level, s);
    if (r.ok) this.mark([{ key: `streak:${level}` }]);
    return r;
  }

  /** Push everything dirty now. Never rejects; concurrent calls share the running push. */
  flush(): Promise<void> {
    if (this.running) { this.rerun = true; return this.running; }
    const run = this.drain().finally(() => { this.running = null; });
    this.running = run;
    return run;
  }

  private async knownProfiles(): Promise<Map<string, string>> {
    if (!this.known) this.known = snapshot((await this.inner.loadProfiles()).profiles);
    return this.known;
  }

  private mark(changes: { key: DocKey; del?: true }[]): void {
    if (changes.length === 0) return;
    for (const { key, del } of changes) {
      // Strictly increasing across all keys: a rewrite in the same millisecond must not tie (and lose) against its own earlier push.
      this.lastT = Math.max(this.env.clock(), this.lastT + 1);
      this.dirty.set(key, del ? { t: this.lastT, del: true } : { t: this.lastT });
    }
    this.writeOutbox();
    if (this.running) this.rerun = true;
    else this.arm(BATCH_MS);
  }

  private arm(ms: number): void {
    if (this.armed) return;
    this.armed = true;
    this.env.schedule(ms, () => { this.armed = false; void this.flush(); });
  }

  private async drain(): Promise<void> {
    try {
      do {
        this.rerun = false;
        if (this.dirty.size === 0) return;
        const sent = new Map(this.dirty);
        const docs = await this.materialize(sent);
        if (docs.length === 0) { this.writeOutbox(); continue; }
        let reply: PushResult;
        try { reply = await this.transport.push(docs); } catch (e) { this.fail(e); return; }
        const settled = await this.settle(sent, reply);
        if (!settled) { this.fail(null); return; }
        this.succeed();
      } while (this.rerun);
    } catch (e) { this.fail(e); }
  }

  /** Current local content for each sent key; documents that fail validation are dropped from the outbox. */
  private async materialize(sent: Map<DocKey, Dirty>): Promise<SyncDoc[]> {
    const docs: SyncDoc[] = [];
    let profiles: Profile[] | null = null;
    for (const [key, { t, del }] of sent) {
      const [kind, id] = split(key);
      let body: unknown | null = null;
      if (!del) {
        if (kind === 'profile') {
          profiles ??= (await this.inner.loadProfiles()).profiles;
          body = profiles.find(p => p.id === id) ?? null;
        } else if (kind === 'stats') body = await this.inner.loadStats(id);
        else body = await this.inner.loadStreak(Number(id));
      }
      const doc = validateDoc({ key, body, updatedAt: t });
      if (doc) docs.push(doc);
      else this.dropIfUnchanged(key, t);
    }
    return docs;
  }

  /** Ack accepted keys, adopt the server version of rejected ones. A key written again meanwhile stays dirty. Returns false when the reply left a pushed key unanswered. */
  private async settle(sent: Map<DocKey, Dirty>, reply: PushResult): Promise<boolean> {
    const answered = new Set<DocKey>();
    for (const key of reply.accepted) { answered.add(key); this.dropIfUnchanged(key, sent.get(key)?.t); }
    for (const candidate of reply.rejected) {
      const server = validateDoc(candidate);
      if (!server) continue;
      answered.add(server.key);
      const pushed = sent.get(server.key);
      if (!pushed || this.dirty.get(server.key)?.t !== pushed.t) continue; // written again meanwhile: the next push competes
      await this.adopt(server);
      this.dropIfUnchanged(server.key, pushed.t);
    }
    this.writeOutbox();
    for (const [key, d] of sent) if (!answered.has(key) && this.dirty.get(key)?.t === d.t) return false;
    return true;
  }

  private dropIfUnchanged(key: DocKey, t: number | undefined): void {
    if (t !== undefined && this.dirty.get(key)?.t === t) this.dirty.delete(key);
  }

  /** Write a winning server document into the inner store without marking it dirty. */
  private async adopt(doc: SyncDoc): Promise<void> {
    const [kind, id] = split(doc.key);
    if (kind === 'stats') { await (doc.body === null ? this.inner.deleteStats(id) : this.inner.saveStats(id, doc.body as ProfileStats)); return; }
    if (kind === 'streak') { await this.inner.saveStreak(Number(id), doc.body === null ? { cur: 0, best: 0 } : doc.body as Streak); return; }
    const { profiles, activeId } = await this.inner.loadProfiles();
    const rest = profiles.filter(p => p.id !== id);
    const next = doc.body === null ? rest : [...rest, doc.body as Profile];
    if (doc.body !== null) next.sort((a, b) => order(profiles, a.id) - order(profiles, b.id));
    const r = await this.inner.saveProfiles(next, activeId === id && doc.body === null ? null : activeId);
    if (r.ok) this.known = snapshot(next);
  }

  private succeed(): void {
    this.failures = 0;
    if (this.failing) { this.failing = false; this.onStatus({ kind: 'ok' }); }
  }

  private fail(e: unknown): void {
    this.failures++;
    const status = e instanceof TransportError ? e.status : undefined;
    if (!this.failing && (this.failures >= FAILING_AFTER || status === 401 || status === 413)) {
      this.failing = true;
      this.onStatus({ kind: 'failing' });
    }
    if (status === 401 || status === 413) return; // retrying cannot fix these; the next save or boot tries again
    this.arm(Math.min(BACKOFF_BASE_MS * 2 ** (this.failures - 1), BACKOFF_MAX_MS));
  }

  private readOutbox(): void {
    try {
      const raw = this.meta.get(KEYS.sync);
      if (raw === null) return;
      const dirty = (JSON.parse(raw) as { dirty?: Record<string, unknown> }).dirty ?? {};
      for (const [key, v] of Object.entries(dirty)) {
        const d = v as Partial<Dirty> | null;
        if (DOC_KEY.test(key) && d && Number.isFinite(d.t)) this.dirty.set(key as DocKey, d.del ? { t: d.t!, del: true } : { t: d.t! });
      }
    } catch { /* corrupt outbox: start empty */ }
  }

  /** A failed write keeps the dirty set in memory; the next successful write persists it. */
  private writeOutbox(): void {
    try {
      if (this.dirty.size === 0) this.meta.remove(KEYS.sync);
      else this.meta.set(KEYS.sync, JSON.stringify({ dirty: Object.fromEntries(this.dirty) }));
    } catch { /* quota */ }
  }
}

const snapshot = (profiles: Profile[]): Map<string, string> => new Map(profiles.map(p => [p.id, JSON.stringify(p)]));
const split = (key: DocKey): ['profile' | 'stats' | 'streak', string] => {
  const i = key.indexOf(':');
  return [key.slice(0, i) as 'profile' | 'stats' | 'streak', key.slice(i + 1)];
};
const order = (list: Profile[], id: string): number => { const i = list.findIndex(p => p.id === id); return i < 0 ? list.length : i; };
