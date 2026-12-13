import { reconcileClaimGold } from '../profile/claim-reconciliation';
import { DIFF } from '../config/difficulty';
import { AccountRepository } from './account-repository';
import { KEYS } from './keys';
import { docKey, localKeyOf, parseDocKey } from './doc-keys';
import { decodeStreak } from './streak-codec';
import { decodeProfiles, unsupportedProfileSchema } from './profile-codec';
import { profilesToUpgrade } from './profile-upgrades';
import type { KeyValueStore, KvRepository } from './kv-repository';
import type { LockableSaveRepository, SaveRepository, SaveResult } from './repository';
import { validateDoc, wins } from './sync-docs';
import { SyncOutbox, unusable } from './sync-outbox';
import {
  carry, decideServerDoc, DEL, docHash, isPresync, order, provenVersion, pushTime, rebase, resolve, snapshot, unionedStats, type Raw,
  initialFlow, reduce, type SyncEvent, type SyncFlow, type SyncStatus,
} from './sync-core';
import type { InputCapabilities, InputSelection } from '../profile/input-selection';
import { parseProfileList, parseRecord, type Proof, type Stamp } from './sync-state-codec';
import { UNKNOWN_DEVICE, type DocKey, type PushResult, type SyncDoc } from '@wobble/shared/protocol';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from '../config/types';

/** `status` is the HTTP status when the server answered; absent for network errors. */
export class TransportError extends Error {
  /** `code` is `UNKNOWN_DEVICE` only when the host already dropped the secret and a new device may be registered. */
  constructor(message: string, readonly status?: number, readonly code?: string) { super(message); }
}
export interface SyncTransport {
  push(docs: SyncDoc[]): Promise<PushResult>;
  /** Documents changed on the server after `since` (its sequence number) and the cursor to continue from. */
  pull(since: number): Promise<{ docs: SyncDoc[]; cursor: number }>;
}
/** Time and timers come from the host; `storage/` stays free of Date and setTimeout. */
export interface SyncEnv {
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
export class SyncingRepository implements LockableSaveRepository {
  private readonly outbox: SyncOutbox;
  /** `writerOver(this.inner)`: the public methods run it; see there. */
  private readonly direct: SaveRepository;
  private known: Map<string, string> | null = null; // profile id -> serialized profile, as of the last save/load
  private running: Promise<void> | null = null;
  private rerun = false;
  private armed = false;
  private flow: SyncFlow = initialFlow(); // pause, failure count and reported status; see `reduce`
  private lastT = -Infinity;
  private lock: Promise<unknown> = Promise.resolve();
  private starting: Promise<void> | null = null;
  /** The server forgot this device and the host allowed a new one: reset and seed again once the running step ends. */
  private deviceLost = false;

  constructor(
    private readonly inner: KvRepository,
    private readonly meta: KeyValueStore,
    private readonly transport: SyncTransport,
    private readonly env: SyncEnv,
    private readonly onStatus: (s: SyncStatus) => void = () => {},
  ) {
    this.direct = this.writerOver(inner);
    this.outbox = new SyncOutbox(meta, { readRaw: keys => this.readRaw(keys), bump: () => this.bump(), report: e => this.dispatch(e) });
    this.outbox.load();
    this.dispatch({ type: 'check' });
  }

  /** Keep outbox marks and the caller's known profiles in this instance; only lock acquisition is skipped. */
  withWriteLock<T>(run: (writer: SaveRepository) => Promise<T>): Promise<T> {
    return this.serial(() => this.inner.withWriteLock(inner => run(this.writerOver(inner))));
  }

  /**
   * The one list of writes over `inner`: which document kind marks the outbox (`guarded`) and which does not. The write
   * lock hands it out over its locked store; the public methods below run it over `this.inner` in the serial queue.
   */
  private writerOver(inner: KvRepository): SaveRepository {
    return {
      loadSettings: defaults => inner.loadSettings(defaults),
      loadTourPlayers: () => inner.loadTourPlayers(),
      saveSettings: (settings, players) => inner.saveSettings(settings, players),
      initializeInputs: caps => inner.initializeInputs(caps),
      setInputSelection: (id, selection) => inner.setInputSelection(id, selection),
      deleteInputSelection: id => inner.deleteInputSelection(id),
      loadProfiles: () => this.loadProfilesUnlocked(inner),
      saveProfiles: (profiles, activeId) => this.saveProfilesUnlocked(profiles, activeId, inner),
      loadStats: id => inner.loadStats(id),
      saveStats: (id, stats) => this.guarded([{ key: docKey.stats(id), h: docHash(docKey.stats(id), stats) }], () => inner.saveStats(id, stats)),
      deleteStats: id => this.guarded([{ key: docKey.stats(id), h: DEL }], () => inner.deleteStats(id)),
      loadStreak: level => inner.loadStreak(level),
      saveStreak: (level, streak) => this.guarded([{ key: docKey.streak(level), h: docHash(docKey.streak(level), streak) }], () => inner.saveStreak(level, streak)),
    };
  }

  // Loads skip the serial queue; writes and the profile load wait in it.
  loadSettings(defaults?: Settings): Promise<Settings | null> { return this.direct.loadSettings(defaults); }
  loadTourPlayers(): Promise<TourPlayerSeed[] | null> { return this.direct.loadTourPlayers(); }
  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<SaveResult> { return this.serial(() => this.direct.saveSettings(s, tourPlayers)); }
  initializeInputs(caps: InputCapabilities): Promise<SaveResult> { return this.serial(() => this.direct.initializeInputs(caps)); }
  setInputSelection(id: string | null, selection: InputSelection): Promise<SaveResult> { return this.serial(() => this.direct.setInputSelection(id, selection)); }
  deleteInputSelection(id: string): Promise<SaveResult> { return this.serial(() => this.direct.deleteInputSelection(id)); }
  loadStats(profileId: string): Promise<ProfileStats> { return this.direct.loadStats(profileId); }
  loadStreak(level: number): Promise<Streak> { return this.direct.loadStreak(level); }
  loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> { return this.serial(() => this.direct.loadProfiles()); }
  saveProfiles(profiles: Profile[], activeId: string | null): Promise<SaveResult> { return this.serial(() => this.direct.saveProfiles(profiles, activeId)); }
  saveStats(profileId: string, s: ProfileStats): Promise<SaveResult> { return this.serial(() => this.direct.saveStats(profileId, s)); }
  deleteStats(profileId: string): Promise<SaveResult> { return this.serial(() => this.direct.deleteStats(profileId)); }
  saveStreak(level: number, s: Streak): Promise<SaveResult> { return this.serial(() => this.direct.saveStreak(level, s)); }

  private async loadProfilesUnlocked(inner: KvRepository = this.inner): Promise<{ profiles: Profile[]; activeId: string | null }> {
    const r = await inner.loadProfiles();
    // A schema upgrade is an ordinary marked write, retaining queued keys, proofs and cursor.
    // Only recognized persisted legacy profiles are upgrade sources; never rewrite a future document.
    const raw = this.rawProfiles();
    if (raw instanceof Map) {
      const upgrades = profilesToUpgrade(r.profiles, raw);
      if (upgrades.length) {
        const changed = upgrades.map(p => ({ key: docKey.profile(p.id), h: docHash(docKey.profile(p.id), p) }));
        await this.guarded(changed, () => inner.saveProfiles(r.profiles, r.activeId));
      }
    }
    this.known = snapshot(r.profiles);
    return r;
  }

  private async saveProfilesUnlocked(profiles: Profile[], activeId: string | null, inner: KvRepository = this.inner): Promise<SaveResult> {
    // One read of the stored list, before anything is changed: unreadable means refuse, never "empty".
    const stored = this.storedProfiles();
    if (stored === 'error') return { ok: false, reason: 'local' };
    const before = await this.knownProfiles(inner);
    const after = snapshot(profiles);
    const changed: Change[] = [];
    for (const p of profiles) if (before.get(p.id) !== after.get(p.id)) changed.push({ key: docKey.profile(p.id), h: docHash(docKey.profile(p.id), p) });
    for (const id of before.keys()) if (!after.has(id)) changed.push({ key: docKey.profile(id), h: DEL });
    // The caller's list is a view that may predate adoptions (a pull, a rejected push, another tab): write its changes
    // onto the stored list, never the list itself, so documents it never saw are neither dropped nor resurrected.
    // A corrupt stored list is replaced by the caller's.
    const write = stored === 'corrupt' ? profiles : rebase(stored, profiles, before, after);
    const active = activeId !== null && !write.some(p => p.id === activeId) ? (write[0]?.id ?? null) : activeId;
    const r = await this.guarded(changed, () => inner.saveProfiles(write, active, stored === 'corrupt' ? [] : stored.map(p => p.id)));
    if (r.ok) this.known = after; // what the caller has seen, not what is stored
    return r;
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
      } catch (e) { this.noteLost(e); /* else offline or a local store problem: the local data stays authoritative, the push below backs off */ }
      await this.flush();
    })();
    return this.starting;
  }

  /** Push everything marked now. Never rejects; concurrent calls share the running push. */
  flush(): Promise<void> {
    if (!this.flow.active) return Promise.resolve();
    if (this.running) { this.rerun = true; return this.running; }
    const run = this.drain().finally(() => { this.running = null; }).then(() => this.recoverDevice());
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
      this.outbox.reset();
      this.dispatch({ type: 'resume' });
      if (this.outbox.dirty.size > 0) this.arm(BATCH_MS);
    });
  }

  /** `bv.sync` changed in another page: pick up its marks and push them. No-op while paused. */
  async refresh(): Promise<void> {
    if (!this.flow.active) return;
    await this.serial(async () => { this.outbox.persist(); }); // merges the store's marks and stamps into memory
    await this.flush();
  }

  /**
   * The sync state belongs to a device the server does not know (new device, empty server): forget marks, stamps, seed
   * marker and cursor. The next `start` stamps and uploads every local document again. Local documents stay as they are.
   */
  reset(): Promise<void> {
    return this.serial(async () => {
      try { this.meta.remove(KEYS.sync); } catch { this.dispatch({ type: 'outbox', ok: false }); return; }
      this.outbox.reset();
      this.starting = null;
    });
  }

  /** Local writes, snapshots for a push and adoption of server documents run one at a time. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const { exclusive } = this.env;
    // Under the browser-wide lock memory first takes over what other pages wrote since this instance last looked.
    const run = this.lock.then(() => (exclusive ? exclusive(() => { this.outbox.pullStore(); return fn(); }) : fn()));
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
    if (this.outbox.seeded) return Promise.resolve(true);
    return this.serial(async () => {
      // Only on loaded metadata: with bv.sync unread, missing stamps would look like unversioned bodies.
      if (this.outbox.needsReload) this.outbox.load();
      if (this.outbox.needsReload) return false; // metadata read error: incomplete for this boot, like an unreadable document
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
        if (!isPresync(this.outbox.stamps.get(key), docHash(key, r.body))) continue;
        staged.set(key, { t, h: docHash(key, r.body) });
      }
      if (!this.outbox.record(staged, true) || !complete) return false; // a failed record leaves memory as it was
      return this.outbox.markSeeded();
    });
  }

  /** Pull pages until the server has nothing newer; the cursor advances only past pages that were merged completely. */
  private async pull(): Promise<void> {
    for (let pages = 0; pages < MAX_PAGES; pages++) {
      const page = await this.transport.pull(this.outbox.cursor);
      for (const doc of page.docs) if (!(await this.merge(doc))) return;
      if (page.docs.length === 0 || page.cursor <= this.outbox.cursor) return;
      // Another tab may have advanced the cursor meanwhile: never write a smaller one over it. Under the shared lock.
      const durable = await this.serial(async () => this.outbox.advanceCursor(page.cursor));
      if (!durable) return; // not durable: the page is replayed next boot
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
      if (!this.outbox.fresh) return false; // memory may hold stale stamps: never decide against them, the page replays
      const local0 = this.readLocal(server.key);
      const raw = local0.raw;
      if (raw === 'error') return false; // read error: never overwrite unknown local state blind
      if (raw === 'corrupt') {
        // Readable but corrupt: it can never be pushed, so the remote version replaces it instead of stalling the cursor.
        if (!(await this.adopt(server, local0))) return false;
        this.outbox.dropIfUnchanged(server.key, this.outbox.dirty.get(server.key));
        return this.outbox.persist();
      }
      const body = raw === null ? null : raw.body;
      const stamp = this.outbox.stamps.get(server.key);
      const h = docHash(server.key, body);
      let t = body === null || !isPresync(stamp, h) ? pushTime(stamp, h) : undefined;
      if (t === undefined) {
        // Backstop: pre-sync data (no stamp, or a lost write over it) never competes at 0. It counts as local-now, as the
        // seed would have stamped it, and is recorded and marked so the push carries the same version.
        t = this.bump();
        if (!this.outbox.record(new Map([[server.key, { t, h }]]), true)) return false; // not durable: nothing changed, page replays
      }
      const local: SyncDoc = { key: server.key, body, updatedAt: t };
      if (parseDocKey(server.key)?.kind === 'profile') local.body = validateDoc(local)?.body ?? body;
      const decision = decideServerDoc(server, local, raw);
      if (decision.kind === 'union') return this.saveUnion(server, decision.body, decision.winner);
      if (decision.kind === 'keepLocal') return true; // the local version stays; if marked, it is pushed
      if (decision.kind === 'skip') { // nothing to delete, keep the version
        if (!this.outbox.record(new Map([[server.key, { t: server.updatedAt, h: DEL }]]), false)) return false;
      } else if (!(await this.adopt(server, local0))) return false;
      this.outbox.dropIfUnchanged(server.key, this.outbox.dirty.get(server.key)); // the server version supersedes the marked local one
      return this.outbox.persist();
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

  private async knownProfiles(inner: KvRepository = this.inner): Promise<Map<string, string>> {
    if (!this.known) this.known = snapshot((await inner.loadProfiles()).profiles);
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
    if (this.outbox.needsReload) this.outbox.load();
    if (this.outbox.needsReload) { this.outbox.persist(); return { ok: false, reason: 'local' }; } // reports failing
    // Another page's newer stamp may be missing from memory: the write's version must land after it (`bump`), so refuse.
    if (!this.outbox.fresh) { this.outbox.persist(); return { ok: false, reason: 'local' }; }
    // Settle a pending stamp before replacing it: the proof the stored body matches becomes the new `prev`. If the body
    // cannot be read, the old proofs travel along unresolved; if they would not fit, the save is refused untouched.
    const pendingKeys = changes.map(c => c.key).filter(k => this.outbox.stamps.get(k)?.pending);
    const raw = pendingKeys.length > 0 ? this.readRaw(pendingKeys) : new Map<DocKey, Raw>();
    const planned: { key: DocKey; h: string; prev?: number; proofs: Proof[]; presync: boolean }[] = [];
    for (const { key, h } of changes) {
      const old = this.outbox.stamps.get(key), r = raw.get(key);
      // No stamp at all: whatever is stored is pre-sync data, which has no version to carry as `prev`.
      let prev = old?.t, proofs: Proof[] = [], presync = !old;
      if (old?.pending) {
        if (unusable(r)) { prev = old.prev; proofs = carry(old, h); presync = !!old.presync; }
        else { const s = resolve(key, old, r); prev = s.pending ? s.prev : s.t; presync = !!s.presync; }
      }
      if (proofs.length > MAX_PROOFS) return { ok: false, reason: 'local' }; // never evict a proof: refuse before any write
      planned.push({ key, h, prev, proofs, presync });
    }
    const oldStamps = new Map(planned.map(({ key }) => [key, this.outbox.stamps.get(key)]));
    for (const { key, h, prev, proofs, presync } of planned) {
      this.outbox.stage(key, {
        t: this.bump(oldStamps.get(key)?.t), pending: true, h, ...(prev !== undefined ? { prev } : {}), ...(proofs.length ? { proofs } : {}),
        ...(presync && prev === undefined ? { presync: true as const } : {}),
      });
    }
    if (!this.outbox.persist()) {
      // No document write follows, so the new stamps stand for nothing: restore the old ones (the marks stay, harmless).
      this.outbox.restoreStamps(oldStamps);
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
      const s = this.outbox.stamps.get(key), r = raw.get(key);
      if (s?.pending && !unusable(r)) this.outbox.setStamp(key, resolve(key, s, r));
    }
    this.outbox.persist();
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
        const { sent, docs } = await this.serial(async () => this.outbox.snapshotDocs());
        if (sent.size === 0) return;
        if (docs.length === 0) {
          const left = [...sent].filter(([k, v]) => this.outbox.dirty.get(k) === v).map(([k]) => k);
          if (left.every(k => this.outbox.deferred.has(k))) return; // only keys waiting for the seed: nothing failed
          if (left.some(k => !this.outbox.blocked.has(k) && !this.outbox.deferred.has(k))) { this.fail(null); return; } // unreadable keys: back off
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
    // The server refuses these as invalid (version skew): they stay marked locally and blocked, and are no push failure.
    for (const key of sent.keys()) if (reply.invalid.includes(key)) { answered.add(key); this.outbox.blocked.add(key); }
    // Under the shared lock, after memory took over what other pages wrote during the request: a key another page saved
    // meanwhile has a new stamp, hence a new mark version, and stays marked. An acknowledged tombstone keeps its confirmed
    // 'del' stamp: it is the deletion version a delayed pull is compared to.
    await this.serial(async () => {
      this.outbox.ack(reply.accepted, sent);
      this.outbox.persist();
    });
    for (const candidate of reply.rejected) {
      const server = validateDoc(candidate);
      if (!server) continue;
      answered.add(server.key);
      const version = sent.get(server.key);
      if (version === undefined) continue;
      const ok = await this.serial(async () => {
        if (!this.outbox.fresh) return false; // memory may hold stale stamps: retry later
        if (this.outbox.dirty.get(server.key) !== version) return true; // marked again meanwhile: the next push competes
        const local = this.outbox.provenPending(server.key);
        if (local && !wins(server, local)) return true; // the proven local write is newer: it stays marked for the next push
        const current = this.readLocal(server.key);
        if (current.raw === 'error') return false; // unknown local state: retry later
        const union = unionedStats(server, current.raw, true);
        if (union) return this.saveUnion(server, union.body, union.winner); // a newer marked write of the union, not a drop of the mark
        if (!(await this.adopt(server, current))) return false;
        this.outbox.dropIfUnchanged(server.key, version);
        return true;
      });
      if (!ok) adoptedAll = false;
    }
    await this.serial(async () => { this.outbox.persist(); }); // persists the adoptions' dropped marks
    if (!adoptedAll) return false;
    for (const [key, v] of sent) if (!answered.has(key) && !this.outbox.blocked.has(key) && !this.outbox.deferred.has(key) && this.outbox.dirty.get(key) === v) return false;
    return true;
  }

  /**
   * Store a unioned stats body as a new local write: write-ahead stamp strictly newer than the server version, marked, so
   * the push carries the union to every device. Stamp and hash proofs are the ordinary save path's.
   */
  private async saveUnion(server: SyncDoc, merged: ProfileStats, winner: ProfileStats): Promise<boolean> {
    if (this.flow.suspended || AccountRepository.guestCloudHeld(this.meta)) return false;
    this.lastT = Math.max(this.lastT, server.updatedAt); // bump() then lands after the version it merges
    const parsed = parseDocKey(server.key);
    if (parsed?.kind !== 'stats') return false;
    const body = reconcileClaimGold(winner, merged);
    return (await this.guarded([{ key: server.key, h: docHash(server.key, body) }], () => this.inner.saveStats(parsed.id, body))).ok;
  }

  /** Marked keys whose local body fails validation: kept marked and skipped by every push until they change. */
  blockedKeys(): DocKey[] { return this.outbox.blockedKeys(); }

  /**
   * Write-ahead like a save: the remote version is recorded as a pending stamp (hash of what will be stored, `prev` = the
   * proven version of the current body) before the body is written. Stamp write fails: nothing is adopted. Body write
   * fails: the hash does not match and the old body keeps its version via `prev`. Body written: the hash proves the
   * remote version without any further metadata write. `current` is the raw local state read under the same lock. The
   * document is not marked. Without a proven version of the current body the stamp is marked `presync` instead.
   */
  private async adopt(doc: SyncDoc, local: Local): Promise<boolean> {
    if (this.flow.suspended || AccountRepository.guestCloudHeld(this.meta)) return false;
    const current = local.raw;
    if (current === 'error') return false;
    const parsed = parseDocKey(doc.key);
    if (!parsed) return false; // callers pass validated documents
    const stored = parsed.kind === 'streak' && doc.body === null ? decodeStreak(null) : doc.body; // streaks have no removal
    const h = docHash(doc.key, stored);
    const old = this.outbox.stamps.get(doc.key);
    const prev = current === 'corrupt' ? undefined : provenVersion(old, docHash(doc.key, current === null ? null : current.body));
    const presync = prev === undefined; // every pending stamp this version writes carries `prev` or `presync`
    const ahead: Stamp = { t: doc.updatedAt, h, pending: true, ...(prev !== undefined ? { prev } : {}), ...(presync ? { presync: true as const } : {}) };
    if (!this.outbox.record(new Map([[doc.key, ahead]]), false)) return false; // write-ahead failed: memory restored, nothing adopted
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
    if (ok) this.outbox.setStamp(doc.key, { t: doc.updatedAt, h }); // confirmed in memory; the stored body proves it anyway
    return ok;
  }

  /** Run one step of the run state and perform what it asks for. */
  private dispatch(event: SyncEvent): void {
    const { flow, effects } = reduce(this.flow, event);
    this.flow = flow;
    for (const e of effects) { if (e.type === 'notify') this.onStatus(e.status); else this.arm(e.ms); }
  }

  private succeed(): void { this.dispatch({ type: 'pushed' }); }

  private noteLost(e: unknown): boolean {
    if (!(e instanceof TransportError) || e.code !== UNKNOWN_DEVICE) return false;
    this.deviceLost = true; return true;
  }

  /** The sync state belongs to the forgotten device: start over with a new one (reset, seed, pull, push). Local documents stay. */
  private async recoverDevice(): Promise<void> {
    if (!this.deviceLost) return;
    this.deviceLost = false;
    await this.reset();
    await this.start();
  }

  /** Every failure counts; it backs off unless only invalid keys failed (`backoff` false). 401 and a single document over the size limit also report `failing` at once. */
  private fail(e: unknown, backoff = true): void {
    if (this.noteLost(e)) return; // handled by `recoverDevice`: no message
    this.dispatch({ type: 'failed', status: e instanceof TransportError ? e.status : undefined, backoff });
  }
}
