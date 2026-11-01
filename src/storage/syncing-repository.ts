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
interface Change { key: DocKey; del?: true }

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
  private failing = false; // last status reported
  private netFailing = false;
  private outboxFailing = false;
  private lastT = -Infinity;
  private needsReload = false;
  private lock: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly inner: SaveRepository,
    private readonly meta: KeyValueStore,
    private readonly transport: SyncTransport,
    private readonly env: SyncEnv,
    private readonly onStatus: (s: SyncStatus) => void = () => {},
  ) {
    this.readOutbox();
    this.report();
  }

  loadSettings(defaults?: Settings): Promise<Settings | null> { return this.inner.loadSettings(defaults); }
  loadTourPlayers(): Promise<TourPlayerSeed[] | null> { return this.inner.loadTourPlayers(); }
  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<SaveResult> { return this.inner.saveSettings(s, tourPlayers); }
  loadStats(profileId: string): Promise<ProfileStats> { return this.inner.loadStats(profileId); }
  loadStreak(level: number): Promise<Streak> { return this.inner.loadStreak(level); }

  loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> {
    return this.serial(async () => {
      const r = await this.inner.loadProfiles();
      this.known = snapshot(r.profiles);
      return r;
    });
  }

  saveProfiles(profiles: Profile[], activeId: string | null): Promise<SaveResult> {
    return this.serial(async () => {
      const before = await this.knownProfiles();
      const after = snapshot(profiles);
      const changed: Change[] = [];
      for (const [id, raw] of after) if (before.get(id) !== raw) changed.push({ key: `profile:${id}` });
      for (const id of before.keys()) if (!after.has(id)) changed.push({ key: `profile:${id}`, del: true });
      const r = await this.guarded(changed, () => this.inner.saveProfiles(profiles, activeId));
      if (r.ok) this.known = after;
      return r;
    });
  }

  saveStats(profileId: string, s: ProfileStats): Promise<SaveResult> {
    return this.serial(() => this.guarded([{ key: `stats:${profileId}` }], () => this.inner.saveStats(profileId, s)));
  }

  deleteStats(profileId: string): Promise<SaveResult> {
    return this.serial(() => this.guarded([{ key: `stats:${profileId}`, del: true }], () => this.inner.deleteStats(profileId)));
  }

  saveStreak(level: number, s: Streak): Promise<SaveResult> {
    return this.serial(() => this.guarded([{ key: `streak:${level}` }], () => this.inner.saveStreak(level, s)));
  }

  /** Push everything dirty now. Never rejects; concurrent calls share the running push. */
  flush(): Promise<void> {
    if (this.running) { this.rerun = true; return this.running; }
    const run = this.drain().finally(() => { this.running = null; });
    this.running = run;
    return run;
  }

  /** Local writes (snapshot, inner write, outbox update) and adoption of server documents run one at a time. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn);
    this.lock = run.catch(() => {});
    return run;
  }

  private async knownProfiles(): Promise<Map<string, string>> {
    if (!this.known) this.known = snapshot((await this.inner.loadProfiles()).profiles);
    return this.known;
  }

  /**
   * Write-ahead: the dirty marks reach `bv.sync` before the document is written. If the marks cannot be persisted the
   * document is not written either (`local` failure), so a reload can never hold a change the outbox does not know.
   * If the document write fails the marks are taken back; a pushed stale mark would be harmless but pointless.
   */
  private async guarded(changes: Change[], write: () => Promise<SaveResult>): Promise<SaveResult> {
    if (changes.length === 0) return write();
    const prev = new Map<DocKey, Dirty | undefined>();
    const mine = new Map<DocKey, number>();
    for (const { key, del } of changes) {
      // Strictly increasing across all keys: a rewrite in the same millisecond must not tie (and lose) against its own earlier push.
      this.lastT = Math.max(this.env.clock(), this.lastT + 1);
      prev.set(key, this.dirty.get(key));
      mine.set(key, this.lastT);
      this.dirty.set(key, del ? { t: this.lastT, del: true } : { t: this.lastT });
    }
    const undo = (persist: boolean) => {
      for (const [key, t] of mine) {
        if (this.dirty.get(key)?.t !== t) continue;
        const old = prev.get(key);
        if (old) this.dirty.set(key, old); else this.dirty.delete(key);
      }
      if (persist) this.writeOutbox();
    };
    if (!this.writeOutbox()) { undo(false); return { ok: false, reason: 'local' }; }
    const r = await write();
    if (!r.ok) { undo(true); return r; }
    if (this.running) this.rerun = true;
    else this.arm(BATCH_MS);
    return r;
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
        const docs = await this.serial(() => this.materialize(sent)); // not between a mark and its document write
        if (docs.length === 0) { this.writeOutbox(); continue; }
        const { reply, error } = await this.send(docs);
        const settled = await this.settle(sent, reply);
        if (error) { this.fail(error); return; }
        if (!settled) { this.fail(null); return; }
        this.succeed();
      } while (this.rerun);
    } catch (e) { this.fail(e); }
  }

  /** Push; on 413 halve the batch until the server takes it or a single document is too large. Partial replies are kept. */
  private async send(docs: SyncDoc[]): Promise<{ reply: PushResult; error: unknown }> {
    try {
      return { reply: await this.transport.push(docs), error: null };
    } catch (e) {
      if (!(e instanceof TransportError && e.status === 413 && docs.length > 1)) return { reply: { accepted: [], rejected: [] }, error: e };
      const mid = docs.length >> 1;
      const a = await this.send(docs.slice(0, mid));
      const aTooBig = a.error instanceof TransportError && a.error.status === 413;
      if (a.error && !aTooBig) return a;
      const b = await this.send(docs.slice(mid));
      return {
        reply: { accepted: [...a.reply.accepted, ...b.reply.accepted], rejected: [...a.reply.rejected, ...b.reply.rejected] },
        error: b.error ?? a.error,
      };
    }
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

  /** Ack accepted keys, adopt the server version of rejected ones. A key written again meanwhile stays dirty. Returns false when the reply left a pushed key unanswered or a local adoption write failed (the key stays dirty). */
  private async settle(sent: Map<DocKey, Dirty>, reply: PushResult): Promise<boolean> {
    const answered = new Set<DocKey>();
    let adoptedAll = true;
    for (const key of reply.accepted) { answered.add(key); this.dropIfUnchanged(key, sent.get(key)?.t); }
    for (const candidate of reply.rejected) {
      const server = validateDoc(candidate);
      if (!server) continue;
      answered.add(server.key);
      const pushed = sent.get(server.key);
      if (!pushed) continue;
      // The version check and the write happen under the same lock as local saves: nothing can slip in between.
      const ok = await this.serial(async () => {
        if (this.dirty.get(server.key)?.t !== pushed.t) return true; // written again meanwhile: the next push competes
        if (!(await this.adopt(server))) return false;
        this.dropIfUnchanged(server.key, pushed.t);
        return true;
      });
      if (!ok) adoptedAll = false;
    }
    this.writeOutbox();
    if (!adoptedAll) return false;
    for (const [key, d] of sent) if (!answered.has(key) && this.dirty.get(key)?.t === d.t) return false;
    return true;
  }

  private dropIfUnchanged(key: DocKey, t: number | undefined): void {
    if (t !== undefined && this.dirty.get(key)?.t === t) this.dirty.delete(key);
  }

  /** Write a winning server document into the inner store without marking it dirty. */
  private async adopt(doc: SyncDoc): Promise<boolean> {
    const [kind, id] = split(doc.key);
    if (kind === 'stats') return (await (doc.body === null ? this.inner.deleteStats(id) : this.inner.saveStats(id, doc.body as ProfileStats))).ok;
    if (kind === 'streak') return (await this.inner.saveStreak(Number(id), doc.body === null ? { cur: 0, best: 0 } : doc.body as Streak)).ok;
    const { profiles, activeId } = await this.inner.loadProfiles();
    const rest = profiles.filter(p => p.id !== id);
    const next = doc.body === null ? rest : [...rest, doc.body as Profile];
    if (doc.body !== null) next.sort((a, b) => order(profiles, a.id) - order(profiles, b.id));
    const r = await this.inner.saveProfiles(next, activeId === id && doc.body === null ? null : activeId);
    if (r.ok) this.known = snapshot(next);
    return r.ok;
  }

  private succeed(): void {
    this.failures = 0;
    this.netFailing = false;
    this.report();
  }

  /** Every failure backs off; 401 and a single document over the size limit also report `failing` at once. */
  private fail(e: unknown): void {
    this.failures++;
    const status = e instanceof TransportError ? e.status : undefined;
    if (this.failures >= FAILING_AFTER || status === 401 || status === 413) this.netFailing = true;
    this.report();
    this.arm(Math.min(BACKOFF_BASE_MS * 2 ** (this.failures - 1), BACKOFF_MAX_MS));
  }

  /** Emit on transitions only: failing once, ok once on recovery. */
  private report(): void {
    const want = this.netFailing || this.outboxFailing;
    if (want === this.failing) return;
    this.failing = want;
    this.onStatus({ kind: want ? 'failing' : 'ok' });
  }

  /** Merge the persisted outbox into memory. An unreadable store (throws) is retried on the next write; corrupt JSON is ignored. */
  private readOutbox(): void {
    let raw: string | null;
    try { raw = this.meta.get(KEYS.sync); } catch { this.needsReload = true; this.outboxFailing = true; return; }
    this.needsReload = false;
    if (raw === null) return;
    try {
      const dirty = (JSON.parse(raw) as { dirty?: Record<string, unknown> }).dirty ?? {};
      for (const [key, v] of Object.entries(dirty)) {
        const d = v as Partial<Dirty> | null;
        if (DOC_KEY.test(key) && d && Number.isFinite(d.t) && !this.dirty.has(key as DocKey)) this.dirty.set(key as DocKey, d.del ? { t: d.t!, del: true } : { t: d.t! });
      }
    } catch { /* corrupt outbox field: start empty */ }
  }

  /**
   * Persist the `dirty` field and keep every other field of `bv.sync` (later slices store their own state there).
   * Returns false when the store cannot be read or written: the in-memory outbox stays, `failing` is reported, and the
   * next successful write reports `ok`.
   */
  private writeOutbox(): boolean {
    try {
      if (this.needsReload) { this.readOutbox(); if (this.needsReload) throw new Error('bv.sync unreadable'); }
      let rest: Record<string, unknown> = {};
      const raw = this.meta.get(KEYS.sync); // a throwing read must not lead to a write that erases unrelated fields
      try {
        const parsed: unknown = JSON.parse(raw ?? 'null');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) rest = { ...parsed };
      } catch { /* corrupt: only the outbox field is rebuilt */ }
      delete rest.dirty;
      if (this.dirty.size > 0) rest.dirty = Object.fromEntries(this.dirty);
      if (Object.keys(rest).length === 0) this.meta.remove(KEYS.sync);
      else this.meta.set(KEYS.sync, JSON.stringify(rest));
      this.outboxFailing = false;
    } catch { this.outboxFailing = true; }
    this.report();
    return !this.outboxFailing;
  }
}

const snapshot = (profiles: Profile[]): Map<string, string> => new Map(profiles.map(p => [p.id, JSON.stringify(p)]));
const split = (key: DocKey): ['profile' | 'stats' | 'streak', string] => {
  const i = key.indexOf(':');
  return [key.slice(0, i) as 'profile' | 'stats' | 'streak', key.slice(i + 1)];
};
const order = (list: Profile[], id: string): number => { const i = list.findIndex(p => p.id === id); return i < 0 ? list.length : i; };
