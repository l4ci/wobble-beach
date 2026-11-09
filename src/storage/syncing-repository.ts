import { DIFF } from '../config/difficulty';
import { KEYS } from './keys';
import { docKey, localKeyOf, parseDocKey } from './doc-keys';
import { decodeStreak } from './streak-codec';
import { decodeProfiles, unsupportedProfileSchema } from './profile-codec';
import { normStats } from './stats-codec';
import type { KeyValueStore, KvRepository } from './kv-repository';
import type { SaveRepository, SaveResult } from './repository';
import { validateDoc, wins } from './sync-docs';
import {
  ackedMarks, carry, decideServerDoc, DEL, docHash, isPresync, mergeOutbox, order, provenT, provenVersion, pushTime, rebase, resolve, snapshot, unionedStats, type Raw,
  initialFlow, reduce, stampText, syncedOf, type SyncEvent, type SyncFlow, type SyncStatus, type Synced,
} from './sync-core';
import type { InputCapabilities, InputSelection } from '../profile/input-selection';
import {
  decodeOutbox, decodeSyncState, encodeOutbox, isRecord, parseProfileList, parseRecord, parseSyncRest, readCursor,
  type Outbox, type Proof, type Stamp,
} from './sync-state-codec';
import type { DocKey, PushResult, SyncDoc } from '../../packages/shared/src/protocol';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from '../config/types';

/** A stored profile written before the current inventory format (unversioned or version 1): re-projected once on load. */
const needsInventoryUpgrade = (old: Record<string, unknown>): boolean => old.ballEquipmentVersion === undefined || old.ballEquipmentVersion === 1;

/** `status` is the HTTP status when the server answered; absent for network errors. */
export class TransportError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}
export interface SyncTransport {
  push(docs: SyncDoc[]): Promise<PushResult>;
  /** Documents changed on the server after `since` (its sequence number) and the cursor to continue from. */
  pull(since: number): Promise<{ docs: SyncDoc[]; cursor: number }>;
}
/** Time and timers come from the host; `storage/` stays free of Date and setTimeout. */
export interface SyncEnv {
  /** Shared ownership fence, checked under the storage lock before adopting a guest response. */
  canAdopt?(): boolean;
  clock(): number; schedule(ms: number, fn: () => void): void;
  /**
   * Runs one read-modify-write of the shared store while no other page does (a browser-wide lock). Every transaction of
   * this repository (saves, adoption, acknowledgement, seed, reset) goes through it, so pages sharing one storage cannot
   * interleave their writes. Absent: this repository is the only writer.
   */
  exclusive?<T>(fn: () => Promise<T>): Promise<T>;
}
export type { SyncStatus };

/** `h`: hash of the intended stored body, `'del'` for a deletion. */
interface Change { key: DocKey; h: string }
/** One key's raw state; for profiles also the raw list (by id) and the raw active id from the same read. */
interface Local { raw: Raw; list?: Map<string, unknown> | 'corrupt'; active?: string | null }
const unusable = (r: Raw | undefined): r is 'error' | 'corrupt' | undefined => r === undefined || r === 'error' || r === 'corrupt';

const BATCH_MS = 250;
const MAX_PROOFS = 8;
/** Hard bound on pull pages per boot, against a server whose cursor keeps moving. */
const MAX_PAGES = 1000;

/**
 * Writes locally first (the inner repository is the source of truth) and pushes the current local content of every
 * marked key.
 *
 * `bv.sync` holds `keys` (a mark says "this key may differ from the server"; instances share the value, see
 * `mergeOutbox`) and `stamps` (the `updatedAt` per key). One `bv.sync` write marks a key and records its pending stamp
 * before the document is written; a second one confirms the stamp afterwards. Push reads `meta`, the raw store under the inner repository,
 * never the decoding loads, which turn absent or corrupt data into defaults.
 */
export class SyncingRepository implements SaveRepository {
  private dirty = new Map<DocKey, number>(); // key -> mark version
  private blocked = new Set<DocKey>(); // marked keys whose local body is invalid
  private deferred = new Set<DocKey>(); // marked, unstamped keys held back until the seed stamps them
  private stamps = new Map<DocKey, Stamp>();
  private seq = 0;
  private known: Map<string, string> | null = null; // profile id -> serialized profile, as of the last save/load
  private running: Promise<void> | null = null;
  private rerun = false;
  private armed = false;
  private flow: SyncFlow = initialFlow(); // pause, failure count and reported status; see `reduce`
  private lastT = -Infinity;
  private needsReload = false;
  /** False after the re-read of `bv.sync` at the start of the current section failed: memory may miss other pages' stamps. */
  private fresh = true;
  private lock: Promise<unknown> = Promise.resolve();
  private starting: Promise<void> | null = null;
  private seeded = false;
  private cursor = 0;
  /** What memory and the store agreed on at the last read or write of `bv.sync`: the diff against memory is what this instance changed. */
  private synced: Synced = { stamps: new Map(), keys: new Map() };

  constructor(
    private readonly inner: KvRepository,
    private readonly meta: KeyValueStore,
    private readonly transport: SyncTransport,
    private readonly env: SyncEnv,
    private readonly onStatus: (s: SyncStatus) => void = () => {},
  ) {
    this.readOutbox();
    this.dispatch({ type: 'check' });
  }

  loadSettings(defaults?: Settings): Promise<Settings | null> { return this.inner.loadSettings(defaults); }
  loadTourPlayers(): Promise<TourPlayerSeed[] | null> { return this.inner.loadTourPlayers(); }
  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<SaveResult> { return this.serial(() => this.inner.saveSettings(s, tourPlayers)); }
  initializeInputs(caps: InputCapabilities): Promise<SaveResult> {
    return this.serial(() => this.inner.initializeInputs(caps));
  }
  setInputSelection(id: string | null, selection: InputSelection): Promise<SaveResult> {
    return this.serial(() => this.inner.setInputSelection(id, selection));
  }
  deleteInputSelection(id: string): Promise<SaveResult> {
    return this.serial(() => this.inner.deleteInputSelection(id));
  }
  loadStats(profileId: string): Promise<ProfileStats> { return this.inner.loadStats(profileId); }
  loadStreak(level: number): Promise<Streak> { return this.inner.loadStreak(level); }

  loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> {
    return this.serial(async () => {
      const r = await this.inner.loadProfiles();
      // A schema upgrade is an ordinary marked write, retaining queued keys, proofs and cursor.
      // Only recognized persisted legacy profiles are upgrade sources; never rewrite a future document.
      const raw = this.rawProfiles();
      if (raw instanceof Map) {
        const upgrades = r.profiles.filter(p => { const old = raw.get(p.id); return isRecord(old) && needsInventoryUpgrade(old); });
        if (upgrades.length) {
          const changed = upgrades.map(p => ({ key: docKey.profile(p.id), h: docHash(docKey.profile(p.id), p) }));
          await this.guarded(changed, () => this.inner.saveProfiles(r.profiles, r.activeId));
        }
      }
      this.known = snapshot(r.profiles);
      return r;
    });
  }

  saveProfiles(profiles: Profile[], activeId: string | null): Promise<SaveResult> {
    return this.serial(async () => {
      // One read of the stored list, before anything is changed: unreadable means refuse, never "empty".
      const stored = this.storedProfiles();
      if (stored === 'error') return { ok: false, reason: 'local' };
      const before = await this.knownProfiles();
      const after = snapshot(profiles);
      const changed: Change[] = [];
      for (const p of profiles) if (before.get(p.id) !== after.get(p.id)) changed.push({ key: docKey.profile(p.id), h: docHash(docKey.profile(p.id), p) });
      for (const id of before.keys()) if (!after.has(id)) changed.push({ key: docKey.profile(id), h: DEL });
      // The caller's list is a view that may predate adoptions (a pull, a rejected push, another tab): write its changes
      // onto the stored list, never the list itself, so documents it never saw are neither dropped nor resurrected.
      // A corrupt stored list is replaced by the caller's.
      const write = stored === 'corrupt' ? profiles : rebase(stored, profiles, before, after);
      const active = activeId !== null && !write.some(p => p.id === activeId) ? (write[0]?.id ?? null) : activeId;
      const r = await this.guarded(changed, () => this.inner.saveProfiles(write, active, stored === 'corrupt' ? [] : stored.map(p => p.id)));
      if (r.ok) this.known = after; // what the caller has seen, not what is stored
      return r;
    });
  }

  saveStats(profileId: string, s: ProfileStats): Promise<SaveResult> {
    return this.serial(() => this.guarded([{ key: docKey.stats(profileId), h: docHash(docKey.stats(profileId), s) }], () => this.inner.saveStats(profileId, s)));
  }

  deleteStats(profileId: string): Promise<SaveResult> {
    return this.serial(() => this.guarded([{ key: docKey.stats(profileId), h: DEL }], () => this.inner.deleteStats(profileId)));
  }

  saveStreak(level: number, s: Streak): Promise<SaveResult> {
    return this.serial(() => this.guarded([{ key: docKey.streak(level), h: docHash(docKey.streak(level), s) }], () => this.inner.saveStreak(level, s)));
  }

  /**
   * Boot sync, in the background: seed once, pull and merge, then push. Never rejects. Nothing here holds the lock across
   * a network call, so local loads and saves are served while the pull is in flight. Remote changes reach the live app
   * state at the next boot.
   */
  start(): Promise<void> {
    if (!this.flow.active) return Promise.resolve();
    this.starting ??= (async () => {
      try {
        // No pull and no push over unseeded local documents: they would compete at 0. The next boot retries the seed.
        if (!(await this.seed())) return;
        await this.pull();
      } catch { /* offline or a local store problem: the local data stays authoritative, the push below backs off */ }
      await this.flush();
    })();
    return this.starting;
  }

  /** Push everything marked now. Never rejects; concurrent calls share the running push. */
  flush(): Promise<void> {
    if (!this.flow.active) return Promise.resolve();
    if (this.running) { this.rerun = true; return this.running; }
    const run = this.drain().finally(() => { this.running = null; });
    this.running = run;
    return run;
  }

  /**
   * Hand the network to another page: saves keep marking and stamping in `bv.sync`, but nothing is pushed, pulled,
   * seeded or retried until `resume`. One page per origin owns the network, so tabs cannot interleave pushes,
   * adoptions, acknowledgements or the registration of a device.
   */
  pause(): void { this.dispatch({ type: 'pause' }); }

  /** Pause for the lifetime of this page: `resume` no longer activates, and nothing adopts a server document. */
  suspend(): void { this.dispatch({ type: 'suspend' }); }
  get suspended(): boolean { return this.flow.suspended; }

  /** Account handover waits until any old guest response has finished adopting. */
  async quiesce(): Promise<void> { await this.starting; await this.running; await this.lock; }

  /** Become the network owner: first re-read everything other pages wrote to `bv.sync` meanwhile, then push what is marked. */
  resume(): Promise<void> {
    return this.serial(async () => {
      this.reloadFromStore();
      this.dispatch({ type: 'resume' });
      if (this.dirty.size > 0) this.arm(BATCH_MS);
    });
  }

  /** `bv.sync` changed in another page: pick up its marks and push them. No-op while paused. */
  async refresh(): Promise<void> {
    if (!this.flow.active) return;
    await this.serial(async () => { this.writeOutbox(); }); // merges the store's marks and stamps into memory
    await this.flush();
  }

  /**
   * The sync state belongs to a device the server does not know (new device, empty server): forget marks, stamps, seed
   * marker and cursor. The next `start` stamps and uploads every local document again. Local documents stay as they are.
   */
  reset(): Promise<void> {
    return this.serial(async () => {
      try { this.meta.remove(KEYS.sync); } catch { this.dispatch({ type: 'outbox', ok: false }); return; }
      this.reloadFromStore();
      this.starting = null;
    });
  }

  private reloadFromStore(): void {
    this.dirty.clear(); this.stamps.clear(); this.blocked.clear(); this.deferred.clear();
    this.seeded = false; this.cursor = 0;
    this.synced = { stamps: new Map(), keys: new Map() };
    this.readOutbox();
  }

  /** Local writes, snapshots for a push and adoption of server documents run one at a time. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const { exclusive } = this.env;
    // Under the browser-wide lock memory first takes over what other pages wrote since this instance last looked.
    const run = this.lock.then(() => (exclusive ? exclusive(() => { this.pullStore(); return fn(); }) : fn()));
    this.lock = run.catch(() => {});
    return run;
  }

  /**
   * One-time upload of what already exists locally: every existing profile, stats and streak body that is pre-sync data
   * (`isPresync`: no stamp, or a pending stamp over pre-sync data whose write did not land) gets one stamp (a single
   * clock reading) and a mark (an existing mark is kept), then the `seeded` marker follows. A crash in between re-seeds,
   * which skips keys that already carry a proven version, so nothing is stamped newer or pushed twice. The seed stays
   * incomplete (no marker; returns false) while the metadata, the profile list or any existing document is unreadable:
   * the readable ones are stamped and marked, the rest are seeded on a later boot.
   */
  private seed(): Promise<boolean> {
    if (this.seeded) return Promise.resolve(true);
    return this.serial(async () => {
      // Only on loaded metadata: with bv.sync unread, missing stamps would look like unversioned bodies.
      if (this.needsReload) this.readOutbox();
      if (this.needsReload) return false; // metadata read error: incomplete for this boot, like an unreadable document
      await this.inner.loadProfiles(); // commits a pending legacy migration so identities and stats are on disk
      const profiles = this.rawProfiles();
      if (profiles === 'error') return false; // read error or uncommitted migration: retry next boot
      // A readable but corrupt identities list is final: no profile documents to seed (a remote version may replace it).
      const ids = profiles === 'corrupt' ? [] : [...profiles.keys()];
      const keys: DocKey[] = [];
      for (const id of ids) keys.push(docKey.profile(id), docKey.stats(id));
      for (const level of DIFF.keys()) keys.push(docKey.streak(level));
      // Every existing body without a proven version, marked or not: no stamp (a mark can outlive a failed write-ahead
      // whose stamp was restored), or an unproven pending stamp (its write was lost; the stored body is older data). Such
      // a body would otherwise compete at 0. The seed version replaces the unproven stamp: no proof matches the body, so
      // its chain only describes writes that never landed. A crash during the seed re-seeds only unproven keys.
      const raw = this.readRaw(keys);
      const t = this.bump();
      let complete = true;
      const staged = new Map<DocKey, Stamp>();
      for (const key of keys) {
        const r = raw.get(key);
        if (r === 'error') { complete = false; continue; } // read error: retry on a later boot
        if (r === 'corrupt') continue; // final and never pushable: no stamp, does not block the marker
        if (!r || !validateDoc({ key, body: r.body, updatedAt: t })) continue; // absent or unusable: nothing to upload
        if (!isPresync(this.stamps.get(key), docHash(key, r.body))) continue;
        staged.set(key, { t, h: docHash(key, r.body) });
      }
      if (!this.record(staged, true) || !complete) return false; // a failed record leaves memory as it was
      if (this.update(rest => { rest.seeded = true; })) this.seeded = true;
      return this.seeded;
    });
  }

  /** Pull pages until the server has nothing newer; the cursor advances only past pages that were merged completely. */
  private async pull(): Promise<void> {
    for (let pages = 0; pages < MAX_PAGES; pages++) {
      const page = await this.transport.pull(this.cursor);
      for (const doc of page.docs) if (!(await this.merge(doc))) return;
      if (page.docs.length === 0 || page.cursor <= this.cursor) return;
      // Another tab may have advanced the cursor meanwhile: never write a smaller one over it. Under the shared lock.
      const stored = await this.serial(async () => {
        let seen = 0;
        const ok = this.update(rest => {
          seen = readCursor(rest.cursor);
          rest.cursor = Math.max(seen, page.cursor);
        });
        return ok ? seen : null;
      });
      const durable = stored !== null;
      if (!durable) return; // not durable: the page is replayed next boot
      this.cursor = Math.max(stored, page.cursor);
    }
  }

  /**
   * Last write wins against the local version of the key. Returns false (the cursor stays) when the result is not durable:
   * the local store or the winning version in `bv.sync` could not be written. Absent locally with a stamp is a tombstone
   * at that stamp (acknowledged deletions keep theirs), so a delayed older live document never resurrects it; a newer
   * remote tombstone over an absent document is recorded as the local version.
   */
  private merge(candidate: SyncDoc): Promise<boolean> {
    const server = validateDoc(candidate);
    if (!server) return Promise.resolve(true); // invalid documents are dropped, the cursor moves on
    return this.serial(async () => {
      if (!this.fresh) return false; // memory may hold stale stamps: never decide against them, the page replays
      const local0 = this.readLocal(server.key);
      const raw = local0.raw;
      if (raw === 'error') return false; // read error: never overwrite unknown local state blind
      if (raw === 'corrupt') {
        // Readable but corrupt: it can never be pushed, so the remote version replaces it instead of stalling the cursor.
        if (!(await this.adopt(server, local0))) return false;
        this.dropIfUnchanged(server.key, this.dirty.get(server.key));
        return this.writeOutbox();
      }
      const body = raw === null ? null : raw.body;
      const stamp = this.stamps.get(server.key);
      const h = docHash(server.key, body);
      let t = body === null || !isPresync(stamp, h) ? pushTime(stamp, h) : undefined;
      if (t === undefined) {
        // Backstop: pre-sync data (no stamp, or a lost write over it) never competes at 0. It counts as local-now, as the
        // seed would have stamped it, and is recorded and marked so the push carries the same version.
        t = this.bump();
        if (!this.record(new Map([[server.key, { t, h }]]), true)) return false; // not durable: nothing changed, page replays
      }
      const local: SyncDoc = { key: server.key, body, updatedAt: t };
      if (parseDocKey(server.key)?.kind === 'profile') local.body = validateDoc(local)?.body ?? body;
      const decision = decideServerDoc(server, local, raw);
      if (decision.kind === 'union') return this.saveUnion(server, decision.body);
      if (decision.kind === 'keepLocal') return true; // the local version stays; if marked, it is pushed
      if (decision.kind === 'skip') { // nothing to delete, keep the version
        if (!this.record(new Map([[server.key, { t: server.updatedAt, h: DEL }]]), false)) return false;
      } else if (!(await this.adopt(server, local0))) return false;
      this.dropIfUnchanged(server.key, this.dirty.get(server.key)); // the server version supersedes the marked local one
      return this.writeOutbox();
    });
  }

  /**
   * The stored profile list decoded like a load, from one read of `bv.identities` and `bv.activeProfile` (which the
   * decoding load would swallow into an empty list). `'error'`: a read threw or a migration is uncommitted.
   */
  private storedProfiles(): Profile[] | 'error' | 'corrupt' {
    let identities: string | null, active: string | null;
    try { identities = this.meta.get(KEYS.identities); active = this.meta.get(KEYS.activeProfile); } catch { return 'error'; }
    const list = this.parseProfiles(identities);
    if (typeof list === 'string') return list;
    let n = 0;
    return decodeProfiles(identities, active, () => `unnamed-${++n}`).profiles;
  }

  private async knownProfiles(): Promise<Map<string, string>> {
    if (!this.known) this.known = snapshot((await this.inner.loadProfiles()).profiles);
    return this.known;
  }

  /**
   * Strictly increasing: a rewrite in the same millisecond must not tie (and lose) against its own earlier push. `after`
   * is the version a local write replaces: the write lands strictly after it, even when another tab wrote it in the same
   * millisecond or another device with a clock ahead did. The floor does not raise `lastT`, so one future version does
   * not drag the versions of unrelated keys along.
   */
  private bump(after = -Infinity): number {
    this.lastT = Math.max(this.env.clock(), this.lastT + 1);
    return Math.max(this.lastT, after + 1);
  }

  /**
   * Write-ahead: one `bv.sync` write marks the keys and records their pending stamps before the document is written. If
   * it cannot be persisted the document is not written (`local` failure), so a reload never holds a change the outbox
   * does not know. Marks are never taken back. After a successful write the stamps are confirmed.
   */
  private async guarded(changes: Change[], write: () => Promise<SaveResult>): Promise<SaveResult> {
    if (changes.length === 0) return write();
    // `prev` and `presync` are derived from the stamps in memory: with bv.sync unread they would be missing, and the old
    // body would later look like pre-sync data. Reload first; refuse the save if the metadata cannot be read.
    if (this.needsReload) this.readOutbox();
    if (this.needsReload) { this.writeOutbox(); return { ok: false, reason: 'local' }; } // reports failing
    // Another page's newer stamp may be missing from memory: the write's version must land after it (`bump`), so refuse.
    if (!this.fresh) { this.writeOutbox(); return { ok: false, reason: 'local' }; }
    // Settle a pending stamp before replacing it: the proof the stored body matches becomes the new `prev`. If the body
    // cannot be read, the old proofs travel along unresolved; if they would not fit, the save is refused untouched.
    const pendingKeys = changes.map(c => c.key).filter(k => this.stamps.get(k)?.pending);
    const raw = pendingKeys.length > 0 ? this.readRaw(pendingKeys) : new Map<DocKey, Raw>();
    const planned: { key: DocKey; h: string; prev?: number; proofs: Proof[]; presync: boolean }[] = [];
    for (const { key, h } of changes) {
      const old = this.stamps.get(key), r = raw.get(key);
      // No stamp at all: whatever is stored is pre-sync data, which has no version to carry as `prev`.
      let prev = old?.t, proofs: Proof[] = [], presync = !old;
      if (old?.pending) {
        if (unusable(r)) { prev = old.prev; proofs = carry(old, h); presync = !!old.presync; }
        else { const s = resolve(key, old, r); prev = s.pending ? s.prev : s.t; presync = !!s.presync; }
      }
      if (proofs.length > MAX_PROOFS) return { ok: false, reason: 'local' }; // never evict a proof: refuse before any write
      planned.push({ key, h, prev, proofs, presync });
    }
    const oldStamps = new Map(planned.map(({ key }) => [key, this.stamps.get(key)]));
    for (const { key, h, prev, proofs, presync } of planned) {
      this.dirty.set(key, ++this.seq);
      this.stamps.set(key, {
        t: this.bump(oldStamps.get(key)?.t), pending: true, h, ...(prev !== undefined ? { prev } : {}), ...(proofs.length ? { proofs } : {}),
        ...(presync && prev === undefined ? { presync: true as const } : {}),
      });
    }
    if (!this.writeOutbox()) {
      // No document write follows, so the new stamps stand for nothing: restore the old ones (the marks stay, harmless).
      for (const [key, old] of oldStamps) if (old) this.stamps.set(key, old); else this.stamps.delete(key);
      return { ok: false, reason: 'local' };
    }
    const r = await write();
    if (!r.ok) return r;
    this.confirm(changes.map(c => c.key));
    if (this.running) this.rerun = true;
    else this.arm(BATCH_MS);
    return r;
  }

  /**
   * Resolve pending stamps against what is now stored: a match on the own proof confirms it, a match on an older proof
   * becomes `prev`, the remaining proofs are dropped. Best effort: an unreadable key stays pending with all its proofs,
   * which the push resolves the same way.
   */
  private confirm(keys: DocKey[]): void {
    const raw = this.readRaw(keys);
    for (const key of keys) {
      const s = this.stamps.get(key), r = raw.get(key);
      if (s?.pending && !unusable(r)) this.stamps.set(key, resolve(key, s, r));
    }
    this.writeOutbox();
  }

  private arm(ms: number): void {
    if (this.armed || !this.flow.active) return;
    this.armed = true;
    this.env.schedule(ms, () => { this.armed = false; void this.flush(); });
  }

  private async drain(): Promise<void> {
    try {
      do {
        this.rerun = false;
        const { sent, docs } = await this.serial(async () => this.snapshotDocs());
        if (sent.size === 0) return;
        if (docs.length === 0) {
          const left = [...sent].filter(([k, v]) => this.dirty.get(k) === v).map(([k]) => k);
          if (left.every(k => this.deferred.has(k))) return; // only keys waiting for the seed: nothing failed
          if (left.some(k => !this.blocked.has(k) && !this.deferred.has(k))) { this.fail(null); return; } // unreadable keys: back off
          if (left.length > 0) { this.fail(null, false); return; } // only invalid keys: no timer, the next save retries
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

  /*
   * Recovery invariants (a crash at each point, then a reload and a push):
   * 1. before the mark write: nothing changed locally or in the cloud.
   * 2. after the mark, before the document write: the old body does not match the pending hash, so it keeps its version
   *    (`prev`); pre-sync data under the stamp (`presync`) gets the seed's clock version; an absent body, `prev` or 0.
   * 3. after the document write, before confirmation: the stored body matches the pending hash, so it goes out with its `t`.
   * 4. after confirmation: the body goes out with its save-time `t`; after a removal, the tombstone with its delete-time `t`.
   * 5. after the push, before the ack is persisted: the same body and `t` again, a server no-op. Unreadable keys are skipped.
   * A save that cannot read the stored body carries the replaced pending proofs (newest first, one per body) so 2/3
   * still hold. Proofs are only ever dropped by a successful read that resolves them, or never added because the save
   * is refused: past MAX_PROOFS unresolved proofs a save returns a `local` failure without touching outbox or document.
   * Every pending stamp (save or adoption) is written with `prev` or `presync`; one loaded with neither is pre-T5
   * metadata and means pre-sync data under it (migrated to `presync` on load).
   * No push sees an unpersisted stamp: the seed, the merge backstop, the merge's tombstone version, the adoption
   * write-ahead and the push-time clock version of pre-sync data all go through `record()`, which restores memory when
   * the bv.sync write fails (the push then skips that key); a save's write-ahead restores its stamps the same way.
   */

  /**
   * Under the lock of this instance: none of its saves sits between a mark and its document. A pending stamp of another
   * instance's save in flight can still show up here; it is not proven by the stored body, so the key is pushed at its
   * proven version (or the seed/clock version for pre-sync data) and the other instance's own flow settles it.
   * Memory is first merged with the store: another instance may have saved a marked key since this one last synced, and
   * its body must go out with its stamp, never with this instance's older one (a stale version could lose the
   * server's tie-break and the adoption would then overwrite the newer local body). If that merge fails, nothing is
   * pushed: the keys stay marked and the push backs off.
   */
  private snapshotDocs(): { sent: Map<DocKey, number>; docs: SyncDoc[] } {
    if (this.dirty.size > 0 && !this.writeOutbox()) return { sent: new Map(this.dirty), docs: [] };
    const sent = new Map(this.dirty);
    const docs: SyncDoc[] = [];
    if (sent.size === 0) return { sent, docs };
    const raw = this.readRaw([...sent.keys()]);
    let outboxChanged = false; // a stamp set or removed, or a mark dropped: one merge write persists all of it
    for (const key of sent.keys()) {
      const r = raw.get(key)!;
      if (unusable(r)) continue; // stays marked; settle reports the push failing, so it backs off
      const body = r === null ? null : r.body;
      const normalized = validateDoc({ key, body, updatedAt: 0 });
      if (!normalized) { this.blocked.add(key); continue; } // stays marked, reported via blockedKeys()
      this.blocked.delete(key);
      const h = docHash(key, body);
      const s = this.stamps.get(key);
      // Absent without a proven version: the write behind the mark never landed (a failed first save), so there is no
      // document and no deletion to send. Never a tombstone at 0; the mark and its pending stamp have nothing left to say.
      if (body === null && provenVersion(s, h) === undefined) {
        this.dropIfUnchanged(key, sent.get(key));
        if (!this.dirty.has(key)) { this.stamps.delete(key); outboxChanged = true; } // re-marked meanwhile: the new write owns the stamp
        continue;
      }
      let t = body === null || !isPresync(s, h) ? pushTime(s, h) : undefined;
      if (t === undefined) {
        // Pre-sync data never goes out at 0. Unseeded: it waits for the seed. Seeded: it was never versioned here, so it
        // gets the seed's version, a clock reading.
        if (!this.seeded) { this.deferred.add(key); continue; }
        t = this.bump();
        // Persisted before publication; a failed record skips the key this push (memory restored, mark kept, backoff).
        if (!this.record(new Map([[key, { t, h }]]), false)) continue;
      }
      this.deferred.delete(key);
      if (!s || s.pending || s.h !== h) { this.stamps.set(key, { t, h }); outboxChanged = true; }
      docs.push({ key, body: parseDocKey(key)?.kind === 'profile' ? normalized.body : body, updatedAt: t });
    }
    if (outboxChanged) this.writeOutbox();
    return { sent, docs };
  }

  /**
   * Raw local state per key, read from `meta` (never from the decoding loads). Stats and streaks: absent key = tombstone,
   * unparseable or non-object = corrupt. Profiles: `bv.identities` is read once; an id missing from a parsed list is a
   * tombstone; an unparseable or non-list value is corrupt. Without `bv.identities` a legacy `bv.profiles` /
   * `bv.profile` means an uncommitted migration: error for all. Any read that throws is an error, never a tombstone.
   */
  private readRaw(keys: DocKey[]): Map<DocKey, Raw> {
    const out = new Map<DocKey, Raw>();
    let profiles: Map<string, unknown> | 'error' | 'corrupt' | undefined;
    for (const key of keys) {
      const parsed = parseDocKey(key);
      if (!parsed) { out.set(key, 'error'); continue; }
      if (parsed.kind === 'profile') {
        const { id } = parsed;
        profiles ??= this.rawProfiles();
        out.set(key, typeof profiles === 'string' ? profiles : profiles.has(id) ? { body: profiles.get(id) } : null);
        continue;
      }
      let raw: string | null;
      try { raw = this.meta.get(localKeyOf(parsed)); } catch { out.set(key, 'error'); continue; }
      if (raw === null) { out.set(key, null); continue; }
      out.set(key, parseRecord(raw));
    }
    return out;
  }

  /**
   * Local state of one key read once, under the caller's lock. For profiles also the whole raw list and the raw active
   * id, so an adoption rewrites the list from exactly this read; any read error makes the whole state an error.
   */
  private readLocal(key: DocKey): Local {
    const parsed = parseDocKey(key);
    if (parsed?.kind !== 'profile') { const r = this.readRaw([key]).get(key); return { raw: r === undefined ? 'error' : r }; } // null = absent
    const list = this.rawProfiles();
    if (list === 'error') return { raw: 'error' };
    let active: string | null;
    try { active = this.meta.get(KEYS.activeProfile); } catch { return { raw: 'error' }; }
    const { id } = parsed;
    const raw: Raw = list === 'corrupt' ? 'corrupt' : list.has(id) ? { body: list.get(id) } : null;
    return { raw, list, active };
  }

  /**
   * Apply `stamps` (and marks for keys not yet marked, when `mark`) and persist them in one bv.sync write. If the write
   * fails, memory is restored before returning: this runs synchronously under the lock, so no push ever sees a stamp
   * or mark that was not persisted.
   */
  private record(stamps: Map<DocKey, Stamp>, mark: boolean): boolean {
    if (stamps.size === 0) return this.writeOutbox();
    const before = new Map([...stamps.keys()].map(k => [k, this.stamps.get(k)]));
    const marked: DocKey[] = [];
    for (const [key, stamp] of stamps) {
      this.stamps.set(key, stamp);
      if (mark && !this.dirty.has(key)) { this.dirty.set(key, ++this.seq); marked.push(key); }
    }
    if (this.writeOutbox()) return true;
    for (const [key, old] of before) if (old) this.stamps.set(key, old); else this.stamps.delete(key);
    for (const key of marked) this.dirty.delete(key);
    return false;
  }

  private rawProfiles(): Map<string, unknown> | 'error' | 'corrupt' {
    try { return this.parseProfiles(this.meta.get(KEYS.identities)); } catch { return 'error'; }
  }

  /** The stored identities by id; absent without a legacy source is empty, with one an uncommitted migration (error). */
  private parseProfiles(raw: string | null): Map<string, unknown> | 'error' | 'corrupt' {
    try {
      if (raw === null) return this.meta.get(KEYS.nestedProfiles) !== null || this.meta.get(KEYS.legacyProfile) !== null ? 'error' : new Map();
    } catch { return 'error'; }
    if (unsupportedProfileSchema(raw)) return 'error';
    return parseProfileList(raw);
  }

  /** Push; on 413 halve the batch until the server takes it or a single document is too large. Partial replies are kept. */
  private async send(docs: SyncDoc[]): Promise<{ reply: PushResult; error: unknown }> {
    try {
      return { reply: await this.transport.push(docs), error: null };
    } catch (e) {
      if (!(e instanceof TransportError && e.status === 413 && docs.length > 1)) return { reply: { accepted: [], rejected: [], invalid: [] }, error: e };
      const mid = docs.length >> 1;
      const a = await this.send(docs.slice(0, mid));
      const aTooBig = a.error instanceof TransportError && a.error.status === 413;
      if (a.error && !aTooBig) return a;
      const b = await this.send(docs.slice(mid));
      return {
        reply: { accepted: [...a.reply.accepted, ...b.reply.accepted], rejected: [...a.reply.rejected, ...b.reply.rejected], invalid: [...a.reply.invalid, ...b.reply.invalid] },
        error: b.error ?? a.error,
      };
    }
  }

  /** Ack accepted keys, adopt the server version of rejected ones. A key marked again meanwhile stays marked. Returns false when a pushed key went unanswered or a local adoption write failed (the key stays marked). */
  private async settle(sent: Map<DocKey, number>, reply: PushResult): Promise<boolean> {
    const answered = new Set<DocKey>();
    let adoptedAll = true;
    for (const key of reply.accepted) answered.add(key);
    // Under the shared lock, after memory took over what other pages wrote during the request: a key another page saved
    // meanwhile has a new stamp, hence a new mark version, and stays marked. An acknowledged tombstone keeps its confirmed
    // 'del' stamp: it is the deletion version a delayed pull is compared to.
    await this.serial(async () => {
      for (const key of ackedMarks(reply.accepted, sent, this.dirty)) { this.dirty.delete(key); this.blocked.delete(key); }
      this.writeOutbox();
    });
    for (const candidate of reply.rejected) {
      const server = validateDoc(candidate);
      if (!server) continue;
      answered.add(server.key);
      const version = sent.get(server.key);
      if (version === undefined) continue;
      const ok = await this.serial(async () => {
        if (!this.fresh) return false; // memory may hold stale stamps: retry later
        if (this.dirty.get(server.key) !== version) return true; // marked again meanwhile: the next push competes
        const local = this.provenPending(server.key);
        if (local && !wins(server, local)) return true; // the proven local write is newer: it stays marked for the next push
        const current = this.readLocal(server.key);
        if (current.raw === 'error') return false; // unknown local state: retry later
        const union = unionedStats(server, current.raw, true);
        if (union) return this.saveUnion(server, union); // a newer marked write of the union, not a drop of the mark
        if (!(await this.adopt(server, current))) return false;
        this.dropIfUnchanged(server.key, version);
        return true;
      });
      if (!ok) adoptedAll = false;
    }
    await this.serial(async () => { this.writeOutbox(); }); // persists the adoptions' dropped marks
    if (!adoptedAll) return false;
    for (const [key, v] of sent) if (!answered.has(key) && !this.blocked.has(key) && !this.deferred.has(key) && this.dirty.get(key) === v) return false;
    return true;
  }

  /**
   * Store a unioned stats body as a new local write: write-ahead stamp strictly newer than the server version, marked, so
   * the push carries the union to every device. Stamp and hash proofs are the ordinary save path's.
   */
  private async saveUnion(server: SyncDoc, body: ProfileStats): Promise<boolean> {
    if (this.flow.suspended || this.env.canAdopt?.() === false) return false;
    this.lastT = Math.max(this.lastT, server.updatedAt); // bump() then lands after the version it merges
    const parsed = parseDocKey(server.key);
    if (parsed?.kind !== 'stats') return false;
    return (await this.guarded([{ key: server.key, h: docHash(server.key, body) }], () => this.inner.saveStats(parsed.id, body))).ok;
  }

  /** The local document of a key whose pending stamp is proven by the stored body, as a versioned doc; else null. */
  private provenPending(key: DocKey): SyncDoc | null {
    const s = this.stamps.get(key);
    if (!s?.pending) return null;
    const r = this.readRaw([key]).get(key);
    if (unusable(r)) return null;
    const t = provenT(s, docHash(key, r === null ? null : r.body));
    return t === undefined ? null : validateDoc({ key, body: r === null ? null : r.body, updatedAt: t });
  }

  /** Marked keys whose local body fails validation: kept marked and skipped by every push until they change. */
  blockedKeys(): DocKey[] { return [...this.blocked].filter(k => this.dirty.has(k)); }

  private dropIfUnchanged(key: DocKey, version: number | undefined): void {
    if (version !== undefined && this.dirty.get(key) === version) { this.dirty.delete(key); this.blocked.delete(key); }
  }

  /**
   * Write-ahead like a save: the remote version is recorded as a pending stamp (hash of what will be stored, `prev` = the
   * proven version of the current body) before the body is written. Stamp write fails: nothing is adopted. Body write
   * fails: the hash does not match and the old body keeps its version via `prev`. Body written: the hash proves the
   * remote version without any further metadata write. `current` is the raw local state read under the same lock. The
   * document is not marked. Without a proven version of the current body the stamp is marked `presync` instead.
   */
  private async adopt(doc: SyncDoc, local: Local): Promise<boolean> {
    if (this.flow.suspended || this.env.canAdopt?.() === false) return false;
    const current = local.raw;
    if (current === 'error') return false;
    const parsed = parseDocKey(doc.key);
    if (!parsed) return false; // callers pass validated documents
    const stored = parsed.kind === 'streak' && doc.body === null ? decodeStreak(null) : doc.body; // streaks have no removal
    const h = docHash(doc.key, stored);
    const old = this.stamps.get(doc.key);
    const prev = current === 'corrupt' ? undefined : provenVersion(old, docHash(doc.key, current === null ? null : current.body));
    const presync = prev === undefined; // every pending stamp this version writes carries `prev` or `presync`
    const ahead: Stamp = { t: doc.updatedAt, h, pending: true, ...(prev !== undefined ? { prev } : {}), ...(presync ? { presync: true as const } : {}) };
    if (!this.record(new Map([[doc.key, ahead]]), false)) return false; // write-ahead failed: memory restored, nothing adopted
    let ok: boolean;
    if (parsed.kind === 'stats') ok = (await (doc.body === null ? this.inner.deleteStats(parsed.id) : this.inner.saveStats(parsed.id, doc.body as ProfileStats))).ok;
    else if (parsed.kind === 'streak') ok = (await this.inner.saveStreak(parsed.level, decodeStreak(doc.body))).ok;
    else {
      // The write set comes from the raw list read under the same lock, never from a second load (which turns a read
      // error into an empty list and would drop every other profile without a tombstone).
      const profiles = (local.list instanceof Map ? [...local.list.values()] : []) as Profile[]; // corrupt list: replaced
      const activeId = profiles.find(p => p.id === local.active)?.id ?? profiles[0]?.id ?? null;
      const { id } = parsed;
      const rest = profiles.filter(p => p.id !== id);
      const next = doc.body === null ? rest : [...rest, doc.body as Profile];
      if (doc.body !== null) next.sort((a, b) => order(profiles, a.id) - order(profiles, b.id));
      const r = await this.inner.saveProfiles(next, activeId === id && doc.body === null ? (rest[0]?.id ?? null) : activeId, profiles.map(p => p.id));
      ok = r.ok;
    }
    if (ok) this.stamps.set(doc.key, { t: doc.updatedAt, h }); // confirmed in memory; the stored body proves it anyway
    return ok;
  }

  /** Run one step of the run state and perform what it asks for. */
  private dispatch(event: SyncEvent): void {
    const { flow, effects } = reduce(this.flow, event);
    this.flow = flow;
    for (const e of effects) { if (e.type === 'notify') this.onStatus(e.status); else this.arm(e.ms); }
  }

  private succeed(): void { this.dispatch({ type: 'pushed' }); }

  /** Every failure counts; it backs off unless only invalid keys failed (`backoff` false). 401 and a single document over the size limit also report `failing` at once. */
  private fail(e: unknown, backoff = true): void {
    this.dispatch({ type: 'failed', status: e instanceof TransportError ? e.status : undefined, backoff });
  }

  /** Merge the persisted outbox into memory. An unreadable store (throws) is retried on the next write; corrupt JSON is ignored. */
  private readOutbox(): void {
    let raw: string | null;
    try { raw = this.meta.get(KEYS.sync); } catch { this.needsReload = true; this.dispatch({ type: 'outboxUnreadable' }); return; }
    this.needsReload = false;
    if (raw === null) return;
    const state = decodeSyncState(raw);
    if (state.seeded) this.seeded = true;
    if (state.cursor > this.cursor) this.cursor = state.cursor;
    const stored = state.outbox;
    for (const key of stored.keys) if (!this.dirty.has(key)) this.dirty.set(key, ++this.seq);
    for (const [key, stamp] of stored.stamps) if (!this.stamps.has(key)) this.stamps.set(key, stamp);
    this.synced = syncedOf(stored.stamps, new Map([...stored.keys].map(k => [k, this.dirty.get(k) ?? 0])));
  }

  /**
   * Persist `keys` and `stamps` as a merge: the store is read fresh and only what this instance changed since it last
   * synced (`synced` against memory) is applied on top, so another instance's stamps and marks for other keys survive.
   * Afterwards memory takes over the entries it did not change itself. A mark another instance removed comes back only
   * if this instance changed the key since (a new mark version or stamp); otherwise it is a redundant push at worst.
   * See `update`.
   */
  private writeOutbox(): boolean {
    const out: { merged?: Outbox } = {};
    const ok = this.update(rest => {
      const merged = mergeOutbox(decodeOutbox(rest), { keys: this.dirty, stamps: this.stamps }, this.synced);
      encodeOutbox(rest, merged);
      out.merged = merged;
    });
    if (ok && out.merged) this.takeOver(out.merged);
    return ok;
  }

  private takeOver({ keys, stamps }: Outbox): void {
    for (const key of keys) if (!this.dirty.has(key)) this.dirty.set(key, ++this.seq);
    for (const [key, stamp] of stamps) {
      // A stamp another instance wrote over ours for a marked key: bump the mark version, so an ack of a push that
      // carried our older stamp cannot drop the mark (the other instance's document still has to go out).
      const mine = this.stamps.get(key);
      if (mine && this.dirty.has(key) && stampText(mine) !== stampText(stamp)) this.dirty.set(key, ++this.seq);
      this.stamps.set(key, stamp);
    }
    this.synced = syncedOf(this.stamps, this.dirty);
  }

  /** `writeOutbox` without the write: memory takes over other pages' marks, stamps, seed marker and cursor. Best effort. */
  private pullStore(): void {
    if (this.needsReload) { this.readOutbox(); this.fresh = !this.needsReload; return; }
    this.fresh = false;
    try {
      const raw = this.meta.get(KEYS.sync);
      if (raw === null) { this.fresh = true; return; }
      const state = decodeSyncState(raw);
      if (state.seeded) this.seeded = true;
      if (state.cursor > this.cursor) this.cursor = state.cursor;
      this.takeOver(mergeOutbox(state.outbox, { keys: this.dirty, stamps: this.stamps }, this.synced));
      // Nothing was written: the store still holds `state.outbox`, so that is the baseline, not memory. Memory's own
      // unwritten changes (an adoption's confirmed stamp, a dropped mark) stay changes and go out with the next write.
      this.synced = syncedOf(state.outbox.stamps, new Map([...state.outbox.keys].map(k => [k, this.dirty.get(k) ?? 0])));
      this.fresh = true;
    } catch { /* unreadable: merges and adoptions in this section refuse (`fresh`), the next write retries */ }
  }

  /**
   * Read-modify-write of the whole `bv.sync` value: `change` edits the fields it owns, every other field stays (the outbox,
   * the seed marker and the cursor share the key). Returns false when the store cannot be read or written: the in-memory
   * outbox stays, `failing` is reported, and the next successful write reports `ok`.
   */
  private update(change: (rest: Record<string, unknown>) => void): boolean {
    try {
      if (this.needsReload) { this.readOutbox(); if (this.needsReload) throw new Error('bv.sync unreadable'); }
      // A throwing read must not lead to a write that erases unrelated fields; a corrupt value rebuilds only the owned ones.
      const rest = parseSyncRest(this.meta.get(KEYS.sync));
      change(rest);
      if (Object.keys(rest).length === 0) this.meta.remove(KEYS.sync);
      else this.meta.set(KEYS.sync, JSON.stringify(rest));
    } catch { this.dispatch({ type: 'outbox', ok: false }); return false; }
    this.dispatch({ type: 'outbox', ok: true });
    return true;
  }
}
