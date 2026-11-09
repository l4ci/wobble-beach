import { KEYS } from './keys';
import { parseDocKey } from './doc-keys';
import type { KeyValueStore } from './kv-repository';
import {
  ackedMarks, docHash, isPresync, mergeOutbox, provenT, provenVersion, pushTime, stampText, syncedOf, type Raw, type SyncEvent, type Synced,
} from './sync-core';
import { validateDoc } from './sync-docs';
import { decodeOutbox, decodeSyncState, encodeOutbox, parseSyncRest, readCursor, type Outbox, type Stamp } from './sync-state-codec';
import type { DocKey, SyncDoc } from '../../packages/shared/src/protocol';

/** A raw read that gives no usable body: read error, corrupt value, or no answer. */
export const unusable = (r: Raw | undefined): r is 'error' | 'corrupt' | undefined => r === undefined || r === 'error' || r === 'corrupt';

/** What the outbox needs from its owner. It never touches a transport or the document stores itself. */
export interface OutboxDeps {
  /** Raw local state per key, never from the decoding loads (see `SyncingRepository`). */
  readRaw(keys: DocKey[]): Map<DocKey, Raw>;
  /** A strictly increasing clock version. */
  bump(): number;
  /** Persistence outcome of `bv.sync`: `outbox` after each write, `outboxUnreadable` when the store throws on read. */
  report(event: Extract<SyncEvent, { type: 'outbox' | 'outboxUnreadable' }>): void;
}

/**
 * The persisted part of the sync state, in memory and in `bv.sync`: the marks (`dirty`: key to mark version), the stamps
 * (`updatedAt` per key), the seed marker and the pull cursor, which share the one stored value. Pure state and storage:
 * no transport, no document writes. Other pages write the same value, so every write is a merge (`mergeOutbox`) of what
 * this instance changed since it last synced (`synced`) onto a fresh read.
 */
export class SyncOutbox {
  private readonly marks = new Map<DocKey, number>(); // key -> mark version
  private readonly stampMap = new Map<DocKey, Stamp>();
  private seq = 0;
  /** Marked keys whose local body is invalid. */
  readonly blocked = new Set<DocKey>();
  /** Marked, unstamped keys held back until the seed stamps them. */
  readonly deferred = new Set<DocKey>();
  private _seeded = false;
  private _cursor = 0;
  private _needsReload = false;
  /** False after the re-read of `bv.sync` at the start of the current section failed: memory may miss other pages' stamps. */
  private _fresh = true;
  /** What memory and the store agreed on at the last read or write of `bv.sync`: the diff against memory is what this instance changed. */
  private synced: Synced = { stamps: new Map(), keys: new Map() };

  constructor(private readonly meta: KeyValueStore, private readonly deps: OutboxDeps) {}

  get dirty(): ReadonlyMap<DocKey, number> { return this.marks; }
  get stamps(): ReadonlyMap<DocKey, Stamp> { return this.stampMap; }
  get seeded(): boolean { return this._seeded; }
  get cursor(): number { return this._cursor; }
  /** The store could not be read at the last attempt: nothing may be decided on the stamps in memory. */
  get needsReload(): boolean { return this._needsReload; }
  get fresh(): boolean { return this._fresh; }

  /** Marked keys whose local body fails validation: kept marked and skipped by every push until they change. */
  blockedKeys(): DocKey[] { return [...this.blocked].filter(k => this.marks.has(k)); }

  /** Forget marks, stamps, seed marker and cursor, then load the store again. */
  reset(): void {
    this.marks.clear(); this.stampMap.clear(); this.blocked.clear(); this.deferred.clear();
    this._seeded = false; this._cursor = 0;
    this.synced = { stamps: new Map(), keys: new Map() };
    this.load();
  }

  /** Merge the persisted outbox into memory. An unreadable store (throws) is retried on the next write; corrupt JSON is ignored. */
  load(): void {
    let raw: string | null;
    try { raw = this.meta.get(KEYS.sync); } catch { this._needsReload = true; this.deps.report({ type: 'outboxUnreadable' }); return; }
    this._needsReload = false;
    if (raw === null) return;
    const state = decodeSyncState(raw);
    if (state.seeded) this._seeded = true;
    if (state.cursor > this._cursor) this._cursor = state.cursor;
    const stored = state.outbox;
    for (const key of stored.keys) if (!this.marks.has(key)) this.marks.set(key, ++this.seq);
    for (const [key, stamp] of stored.stamps) if (!this.stampMap.has(key)) this.stampMap.set(key, stamp);
    this.synced = syncedOf(stored.stamps, new Map([...stored.keys].map(k => [k, this.marks.get(k) ?? 0])));
  }

  /** Mark a key and set its stamp in memory, unpersisted: the caller persists next and `restoreStamps` on failure. */
  stage(key: DocKey, stamp: Stamp): void {
    this.marks.set(key, ++this.seq);
    this.stampMap.set(key, stamp);
  }

  setStamp(key: DocKey, stamp: Stamp): void { this.stampMap.set(key, stamp); }

  /** Put back stamps taken before a failed write (`undefined`: there was none). The marks stay, harmless. */
  restoreStamps(old: ReadonlyMap<DocKey, Stamp | undefined>): void {
    for (const [key, stamp] of old) if (stamp) this.stampMap.set(key, stamp); else this.stampMap.delete(key);
  }

  /**
   * Persist `keys` and `stamps` as a merge: the store is read fresh and only what this instance changed since it last
   * synced (`synced` against memory) is applied on top, so another instance's stamps and marks for other keys survive.
   * Afterwards memory takes over the entries it did not change itself. A mark another instance removed comes back only
   * if this instance changed the key since (a new mark version or stamp); otherwise it is a redundant push at worst.
   * See `update`.
   */
  persist(): boolean {
    const out: { merged?: Outbox } = {};
    const ok = this.update(rest => {
      const merged = mergeOutbox(decodeOutbox(rest), { keys: this.marks, stamps: this.stampMap }, this.synced);
      encodeOutbox(rest, merged);
      out.merged = merged;
    });
    if (ok && out.merged) this.takeOver(out.merged);
    return ok;
  }

  private takeOver({ keys, stamps }: Outbox): void {
    for (const key of keys) if (!this.marks.has(key)) this.marks.set(key, ++this.seq);
    for (const [key, stamp] of stamps) {
      // A stamp another instance wrote over ours for a marked key: bump the mark version, so an ack of a push that
      // carried our older stamp cannot drop the mark (the other instance's document still has to go out).
      const mine = this.stampMap.get(key);
      if (mine && this.marks.has(key) && stampText(mine) !== stampText(stamp)) this.marks.set(key, ++this.seq);
      this.stampMap.set(key, stamp);
    }
    this.synced = syncedOf(this.stampMap, this.marks);
  }

  /** `persist` without the write: memory takes over other pages' marks, stamps, seed marker and cursor. Best effort. */
  pullStore(): void {
    if (this._needsReload) { this.load(); this._fresh = !this._needsReload; return; }
    this._fresh = false;
    try {
      const raw = this.meta.get(KEYS.sync);
      if (raw === null) { this._fresh = true; return; }
      const state = decodeSyncState(raw);
      if (state.seeded) this._seeded = true;
      if (state.cursor > this._cursor) this._cursor = state.cursor;
      this.takeOver(mergeOutbox(state.outbox, { keys: this.marks, stamps: this.stampMap }, this.synced));
      // Nothing was written: the store still holds `state.outbox`, so that is the baseline, not memory. Memory's own
      // unwritten changes (an adoption's confirmed stamp, a dropped mark) stay changes and go out with the next write.
      this.synced = syncedOf(state.outbox.stamps, new Map([...state.outbox.keys].map(k => [k, this.marks.get(k) ?? 0])));
      this._fresh = true;
    } catch { /* unreadable: merges and adoptions in this section refuse (`fresh`), the next write retries */ }
  }

  /**
   * Read-modify-write of the whole `bv.sync` value: `change` edits the fields it owns, every other field stays (the outbox,
   * the seed marker and the cursor share the key). Returns false when the store cannot be read or written: the in-memory
   * outbox stays, `failing` is reported, and the next successful write reports `ok`.
   */
  update(change: (rest: Record<string, unknown>) => void): boolean {
    try {
      if (this._needsReload) { this.load(); if (this._needsReload) throw new Error('bv.sync unreadable'); }
      // A throwing read must not lead to a write that erases unrelated fields; a corrupt value rebuilds only the owned ones.
      const rest = parseSyncRest(this.meta.get(KEYS.sync));
      change(rest);
      if (Object.keys(rest).length === 0) this.meta.remove(KEYS.sync);
      else this.meta.set(KEYS.sync, JSON.stringify(rest));
    } catch { this.deps.report({ type: 'outbox', ok: false }); return false; }
    this.deps.report({ type: 'outbox', ok: true });
    return true;
  }

  /**
   * Apply `stamps` (and marks for keys not yet marked, when `mark`) and persist them in one bv.sync write. If the write
   * fails, memory is restored before returning: this runs synchronously under the lock, so no push ever sees a stamp
   * or mark that was not persisted.
   */
  record(stamps: Map<DocKey, Stamp>, mark: boolean): boolean {
    if (stamps.size === 0) return this.persist();
    const before = new Map([...stamps.keys()].map(k => [k, this.stampMap.get(k)]));
    const marked: DocKey[] = [];
    for (const [key, stamp] of stamps) {
      this.stampMap.set(key, stamp);
      if (mark && !this.marks.has(key)) { this.marks.set(key, ++this.seq); marked.push(key); }
    }
    if (this.persist()) return true;
    this.restoreStamps(before);
    for (const key of marked) this.marks.delete(key);
    return false;
  }

  /** Persist the seed marker. False when the write failed. */
  markSeeded(): boolean {
    if (!this.update(rest => { rest.seeded = true; })) return false;
    this._seeded = true;
    return true;
  }

  /** Persist a cursor, never a smaller one than another tab stored. False when not durable. */
  advanceCursor(to: number): boolean {
    let seen = 0;
    if (!this.update(rest => { seen = readCursor(rest.cursor); rest.cursor = Math.max(seen, to); })) return false;
    this._cursor = Math.max(seen, to);
    return true;
  }

  /** Drop `key`'s mark when it still carries `version`: a key marked again meanwhile stays marked. */
  dropIfUnchanged(key: DocKey, version: number | undefined): void {
    if (version !== undefined && this.marks.get(key) === version) { this.marks.delete(key); this.blocked.delete(key); }
  }

  /** Drop the marks a push acknowledged; a key marked again since it was sent keeps its mark. Not persisted. */
  ack(accepted: readonly DocKey[], sent: ReadonlyMap<DocKey, number>): void {
    for (const key of ackedMarks(accepted, sent, this.marks)) { this.marks.delete(key); this.blocked.delete(key); }
  }

  /** The local document of a key whose pending stamp is proven by the stored body, as a versioned doc; else null. */
  provenPending(key: DocKey): SyncDoc | null {
    const s = this.stampMap.get(key);
    if (!s?.pending) return null;
    const r = this.deps.readRaw([key]).get(key);
    if (unusable(r)) return null;
    const t = provenT(s, docHash(key, r === null ? null : r.body));
    return t === undefined ? null : validateDoc({ key, body: r === null ? null : r.body, updatedAt: t });
  }

  /**
   * Under the lock of this instance: none of its saves sits between a mark and its document. A pending stamp of another
   * instance's save in flight can still show up here; it is not proven by the stored body, so the key is pushed at its
   * proven version (or the seed/clock version for pre-sync data) and the other instance's own flow settles it.
   * Memory is first merged with the store: another instance may have saved a marked key since this one last synced, and
   * its body must go out with its stamp, never with this instance's older one (a stale version could lose the
   * server's tie-break and the adoption would then overwrite the newer local body). If that merge fails, nothing is
   * pushed: the keys stay marked and the push backs off.
   */
  snapshotDocs(): { sent: Map<DocKey, number>; docs: SyncDoc[] } {
    if (this.marks.size > 0 && !this.persist()) return { sent: new Map(this.marks), docs: [] };
    const sent = new Map(this.marks);
    const docs: SyncDoc[] = [];
    if (sent.size === 0) return { sent, docs };
    const raw = this.deps.readRaw([...sent.keys()]);
    let outboxChanged = false; // a stamp set or removed, or a mark dropped: one merge write persists all of it
    for (const key of sent.keys()) {
      const r = raw.get(key)!;
      if (unusable(r)) continue; // stays marked; settle reports the push failing, so it backs off
      const body = r === null ? null : r.body;
      const normalized = validateDoc({ key, body, updatedAt: 0 });
      if (!normalized) { this.blocked.add(key); continue; } // stays marked, reported via blockedKeys()
      this.blocked.delete(key);
      const h = docHash(key, body);
      const s = this.stampMap.get(key);
      // Absent without a proven version: the write behind the mark never landed (a failed first save), so there is no
      // document and no deletion to send. Never a tombstone at 0; the mark and its pending stamp have nothing left to say.
      if (body === null && provenVersion(s, h) === undefined) {
        this.dropIfUnchanged(key, sent.get(key));
        if (!this.marks.has(key)) { this.stampMap.delete(key); outboxChanged = true; } // re-marked meanwhile: the new write owns the stamp
        continue;
      }
      let t = body === null || !isPresync(s, h) ? pushTime(s, h) : undefined;
      if (t === undefined) {
        // Pre-sync data never goes out at 0. Unseeded: it waits for the seed. Seeded: it was never versioned here, so it
        // gets the seed's version, a clock reading.
        if (!this._seeded) { this.deferred.add(key); continue; }
        t = this.deps.bump();
        // Persisted before publication; a failed record skips the key this push (memory restored, mark kept, backoff).
        if (!this.record(new Map([[key, { t, h }]]), false)) continue;
      }
      this.deferred.delete(key);
      if (!s || s.pending || s.h !== h) { this.stampMap.set(key, { t, h }); outboxChanged = true; }
      docs.push({ key, body: parseDocKey(key)?.kind === 'profile' ? normalized.body : body, updatedAt: t });
    }
    if (outboxChanged) this.persist();
    return { sent, docs };
  }
}
