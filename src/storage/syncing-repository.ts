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
/** Raw presence of a document in the store under the inner repository; throws when the store cannot be read. */
export interface DocPresence { hasDoc(key: DocKey): boolean }

/** The document's own `updatedAt` plus a hash of the body it was stamped with (`'del'` for a tombstone). */
interface Stamp { t: number; h: string }
interface Change { key: DocKey; del?: true }

const BATCH_MS = 250;
const BACKOFF_BASE_MS = 1000;
const BACKOFF_MAX_MS = 5 * 60 * 1000;
const FAILING_AFTER = 5;
const DOC_KEY = /^(profile|stats|streak):/;
const DEL = 'del';

/**
 * Writes locally first (the inner repository is the source of truth) and pushes the current local content of every
 * marked key.
 *
 * `bv.sync` holds `keys`: a mark only says "this key may differ from the server". It carries no content, no tombstone
 * flag and no time. Marks are written ahead of the document (set-union, never rolled back: an extra mark is harmless).
 * Everything else is derived at push time under the lock: a document absent locally is a tombstone, otherwise its body
 * goes out with the `updatedAt` it was stamped with on save (`stamps`). A stale mark on an unchanged document therefore
 * pushes the same body and stamp, which server LWW treats as a no-op. Absence is the raw key missing locally
 * (`hasDoc`), never a body equal to defaults; a key whose read throws is skipped and stays marked.
 */
export class SyncingRepository implements SaveRepository {
  private dirty = new Map<DocKey, number>(); // key -> mark version
  private stamps = new Map<DocKey, Stamp>();
  private seq = 0;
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
    private readonly inner: SaveRepository & DocPresence,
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

  /** Push everything marked now. Never rejects; concurrent calls share the running push. */
  flush(): Promise<void> {
    if (this.running) { this.rerun = true; return this.running; }
    const run = this.drain().finally(() => { this.running = null; });
    this.running = run;
    return run;
  }

  /** Local writes, snapshots for a push and adoption of server documents run one at a time. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn);
    this.lock = run.catch(() => {});
    return run;
  }

  private async knownProfiles(): Promise<Map<string, string>> {
    if (!this.known) this.known = snapshot((await this.inner.loadProfiles()).profiles);
    return this.known;
  }

  private bump(): number {
    // Strictly increasing: a rewrite in the same millisecond must not tie (and lose) against its own earlier push.
    this.lastT = Math.max(this.env.clock(), this.lastT + 1);
    return this.lastT;
  }

  /**
   * Write-ahead: the keys are marked in `bv.sync` before the document is written. If the marks cannot be persisted the
   * document is not written (`local` failure), so a reload never holds a change the outbox does not know. Marks are
   * never taken back. After a successful write the document is stamped.
   */
  private async guarded(changes: Change[], write: () => Promise<SaveResult>): Promise<SaveResult> {
    if (changes.length === 0) return write();
    for (const { key } of changes) this.dirty.set(key, ++this.seq);
    if (!this.writeOutbox()) return { ok: false, reason: 'local' };
    const stamped = changes.map(c => ({ ...c, t: this.bump() }));
    const r = await write();
    if (!r.ok) return r;
    await this.stamp(stamped);
    if (this.running) this.rerun = true;
    else this.arm(BATCH_MS);
    return r;
  }

  /** Record the stamp of each freshly written document (best effort: a lost stamp is repaired at push time). */
  private async stamp(changes: (Change & { t: number })[]): Promise<void> {
    const profiles = changes.some(c => !c.del && c.key.startsWith('profile:')) ? (await this.inner.loadProfiles()).profiles : [];
    for (const { key, del, t } of changes) {
      if (del) { this.stamps.set(key, { t, h: DEL }); continue; }
      let body: unknown;
      try { body = await this.current(key, profiles); } catch { continue; }
      if (body != null) this.stamps.set(key, { t, h: hash(body) });
    }
    this.writeOutbox();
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
        const { sent, docs } = await this.serial(() => this.snapshotDocs());
        if (sent.size === 0) return;
        if (docs.length === 0) {
          if ([...sent].some(([k, v]) => this.dirty.get(k) === v)) { this.fail(null); return; } // only unreadable keys left
          continue;
        }
        const { reply, error } = await this.send(docs);
        const settled = await this.settle(sent, reply);
        if (error) { this.fail(error); return; }
        if (!settled) { this.fail(null); return; }
        this.succeed();
      } while (this.rerun);
    } catch (e) { this.fail(e); }
  }

  /** Under the lock: no save can sit between a mark and its document. */
  private async snapshotDocs(): Promise<{ sent: Map<DocKey, number>; docs: SyncDoc[] }> {
    const sent = new Map(this.dirty);
    const docs: SyncDoc[] = [];
    if (sent.size === 0) return { sent, docs };
    const profiles = [...sent.keys()].some(k => k.startsWith('profile:')) ? (await this.inner.loadProfiles()).profiles : [];
    let stampsChanged = false;
    for (const [key, version] of sent) {
      let body: unknown;
      try { body = await this.current(key, profiles); } catch { continue; } // unreadable: stays marked, settle reports the push failing
      if (body === undefined) { this.dropIfUnchanged(key, version); stampsChanged = true; continue; } // cannot be pushed
      const known = this.stamps.get(key);
      const h = body === null ? DEL : hash(body);
      // Never mint a fresh stamp here: an unstamped body (crash before the stamp write, or never stamped) could be older
      // than another device's edit and would beat it under LWW. It goes out with the last known stamp, or 0 without one,
      // so at worst the one save whose stamp was lost loses to the cloud.
      const t = known?.t ?? 0;
      if (!known || known.h !== h) { this.stamps.set(key, { t, h }); stampsChanged = true; }
      docs.push({ key, body, updatedAt: t });
    }
    if (stampsChanged) this.writeOutbox();
    return { sent, docs };
  }

  /**
   * Validated local body of a key; `null` = raw key absent locally (tombstone); `undefined` = invalid, never pushed.
   * Throws when the key cannot be read: loads fall back to defaults, so only the raw presence check decides absence.
   */
  private async current(key: DocKey, profiles: Profile[]): Promise<unknown | null | undefined> {
    if (!this.inner.hasDoc(key)) return null;
    const [kind, id] = split(key);
    let body: unknown;
    if (kind === 'profile') {
      body = profiles.find(p => p.id === id);
      if (body === undefined) throw new Error(`${key} listed but not loaded`); // the list read failed: skip, do not drop
    } else if (kind === 'streak') body = await this.inner.loadStreak(Number(id));
    else body = await this.inner.loadStats(id);
    const doc = validateDoc({ key, body, updatedAt: 0 });
    return doc ? doc.body : undefined;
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

  /** Ack accepted keys, adopt the server version of rejected ones. A key marked again meanwhile stays marked. Returns false when a pushed key went unanswered or a local adoption write failed (the key stays marked). */
  private async settle(sent: Map<DocKey, number>, reply: PushResult): Promise<boolean> {
    const answered = new Set<DocKey>();
    let adoptedAll = true;
    for (const key of reply.accepted) {
      answered.add(key);
      this.dropIfUnchanged(key, sent.get(key));
      if (!this.dirty.has(key) && this.stamps.get(key)?.h === DEL) this.stamps.delete(key); // acknowledged tombstone
    }
    for (const candidate of reply.rejected) {
      const server = validateDoc(candidate);
      if (!server) continue;
      answered.add(server.key);
      const version = sent.get(server.key);
      if (version === undefined) continue;
      const ok = await this.serial(async () => {
        if (this.dirty.get(server.key) !== version) return true; // marked again meanwhile: the next push competes
        if (!(await this.adopt(server))) return false;
        this.dropIfUnchanged(server.key, version);
        return true;
      });
      if (!ok) adoptedAll = false;
    }
    this.writeOutbox();
    if (!adoptedAll) return false;
    for (const [key, v] of sent) if (!answered.has(key) && this.dirty.get(key) === v) return false;
    return true;
  }

  private dropIfUnchanged(key: DocKey, version: number | undefined): void {
    if (version !== undefined && this.dirty.get(key) === version) this.dirty.delete(key);
  }

  /** Write a winning server document into the inner store without marking it, and take over its stamp. */
  private async adopt(doc: SyncDoc): Promise<boolean> {
    const [kind, id] = split(doc.key);
    let ok: boolean;
    if (kind === 'stats') ok = (await (doc.body === null ? this.inner.deleteStats(id) : this.inner.saveStats(id, doc.body as ProfileStats))).ok;
    else if (kind === 'streak') ok = (await this.inner.saveStreak(Number(id), doc.body === null ? { cur: 0, best: 0 } : doc.body as Streak)).ok;
    else {
      const { profiles, activeId } = await this.inner.loadProfiles();
      const rest = profiles.filter(p => p.id !== id);
      const next = doc.body === null ? rest : [...rest, doc.body as Profile];
      if (doc.body !== null) next.sort((a, b) => order(profiles, a.id) - order(profiles, b.id));
      const r = await this.inner.saveProfiles(next, activeId === id && doc.body === null ? null : activeId);
      if (r.ok) this.known = snapshot(next);
      ok = r.ok;
    }
    if (ok) this.stamps.set(doc.key, { t: doc.updatedAt, h: doc.body === null ? DEL : hash(doc.body) });
    return ok;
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
      const parsed = JSON.parse(raw) as { keys?: unknown; stamps?: Record<string, Partial<Stamp>> };
      if (Array.isArray(parsed.keys)) {
        for (const key of parsed.keys) if (typeof key === 'string' && DOC_KEY.test(key) && !this.dirty.has(key as DocKey)) this.dirty.set(key as DocKey, ++this.seq);
      }
      for (const [key, s] of Object.entries(parsed.stamps ?? {})) {
        if (DOC_KEY.test(key) && s && Number.isFinite(s.t) && typeof s.h === 'string' && !this.stamps.has(key as DocKey)) this.stamps.set(key as DocKey, { t: s.t!, h: s.h });
      }
    } catch { /* corrupt outbox fields: start empty */ }
  }

  /**
   * Persist `keys` and `stamps`, keeping every other field of `bv.sync` (later slices store their own state there).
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
      } catch { /* corrupt: only the outbox fields are rebuilt */ }
      delete rest.keys; delete rest.stamps;
      if (this.dirty.size > 0) rest.keys = [...this.dirty.keys()];
      if (this.stamps.size > 0) rest.stamps = Object.fromEntries(this.stamps);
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

/** Non-cryptographic 53-bit string hash (cyrb53): detects "body changed since it was stamped". */
function hash(body: unknown): string {
  const str = JSON.stringify(body);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}
