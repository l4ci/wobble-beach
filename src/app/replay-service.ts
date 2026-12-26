import type { ReplaySummary } from '@wobble/shared';
import { ORIGIN } from '../config/language-meta';
import { CUSTOM_DEFAULT } from '../config/rules';
import { checksumMatch } from '../sim/checksum';
import { replayMatch } from '../sim/replay';
import { decodeReplay, validateReplayDoc, type ReplayDoc, type ReplayVerdict } from '../storage/replay-codec';
import { ReplayRequestError, isPermanentReplayRejection, type ReplayCloudPort, type ReplayIdentity } from './replay-cloud';
import type { ReplayStore } from '../storage/replay-store';

/** Match completion is the only recording entry point; listing never mutates match or profile state. */
export class ReplayService {
  /** True while the latest finished match was refused by the store; the replay list tells the player. */
  refused = false;

  private opener: ((doc: ReplayDoc) => void) | null = null;
  private identity: ReplayIdentity | null = null;
  private generation = 0;
  private accountDocs: ReplayDoc[] | null = null;
  /** Verified-shape account bodies of this sign-in by id: a replay never changes, so a list open downloads only new ids (#1655). */
  private loaded = new Map<string, ReplayDoc>();
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly store: ReplayStore, private readonly now: () => number = Date.now, private cloud?: ReplayCloudPort) {}

  /** Plays a verified replay; wiring installs the viewer once it exists. */
  setOpener(opener: (doc: ReplayDoc) => void): void { this.opener = opener; }
  /** Opens a replay only when its re-simulation verifies. */
  open(doc: ReplayDoc): void { if (this.verify(doc) === 'ok') this.opener?.(doc); }
  setCloud(cloud: ReplayCloudPort): void { this.cloud = cloud; cloud.connect(this.identity); }
  connect(identity: ReplayIdentity | null): void {
    this.identity = identity; this.generation++; this.accountDocs = null; this.loaded = new Map();
    this.cloud?.connect(identity);
  }
  source(): 'account' | 'local' { return this.identity && this.accountDocs ? 'account' : 'local'; }
  signedIn(): boolean { return !!this.identity; }
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work); this.queue = next.then(() => {}, () => {}); return next;
  }
  private async retry(generation: number, accountId: string): Promise<void> {
    for (const id of this.store.pending(accountId)) {
      if (generation !== this.generation || !this.cloud) return;
      const doc = this.store.load(id);
      if (!doc) continue;
      try {
        await this.cloud.upload(doc);
        if (generation !== this.generation) return;
        this.store.clearPending(id);
      } catch (error) {
        // Only a permanent rejection unpins; the body stays as a normal local replay. Offline, 5xx and 429 keep the marker.
        if (generation === this.generation && isPermanentReplayRejection(error)) this.store.clearPending(id);
      }
    }
    try { this.store.trim(); } catch { /* storage can become unavailable between requests */ }
  }
  refresh(): Promise<void> {
    const generation = this.generation, identity = this.identity;
    if (!identity || !this.cloud) return Promise.resolve();
    return this.enqueue(async () => {
      if (generation !== this.generation) return;
      await this.retry(generation, identity.accountId);
      if (generation !== this.generation) return;
      try {
        const rows = await this.cloud!.list();
        if (generation !== this.generation) return;
        const loaded = this.loaded;
        const docs = await Promise.all(rows.slice(0, 20).map(async row => {
          const held = loaded.get(row.id);
          if (held) return { ...held, createdAt: row.createdAt };
          let doc: unknown;
          // Another device can delete a listed replay before its body loads: that row is gone, the rest stays.
          try { doc = await this.cloud!.load(row.id); } catch (error) { if (error instanceof ReplayRequestError && error.status === 404) return null; throw error; }
          if (!validateReplayDoc(doc) || doc.id !== row.id) return unplayableSummary(row);
          if (generation === this.generation) loaded.set(row.id, doc);
          return { ...doc, createdAt: row.createdAt };
        }));
        if (generation === this.generation) this.accountDocs = docs.filter(doc => doc !== null).sort((a, b) => b.createdAt - a.createdAt);
      } catch { if (generation === this.generation) this.accountDocs = null; }
    });
  }

  onMatchEnd(doc: ReplayDoc): boolean {
    // Pin the body only when an upload can actually be attempted for this account and device.
    const pin = this.identity && this.cloud && (this.cloud.canUpload?.() ?? true) ? this.identity.accountId : undefined;
    this.refused = !this.store.save({ ...doc, createdAt: this.now() }, pin);
    if (!this.refused && this.identity && this.cloud) {
      const generation = this.generation, accountId = this.identity.accountId;
      void this.enqueue(() => this.retry(generation, accountId));
    }
    return !this.refused;
  }

  list(): ReplayDoc[] { return this.identity && this.accountDocs ? this.accountDocs : this.store.list().slice(0, 5); }

  remove(id: string): boolean | Promise<boolean> {
    if (this.source() !== 'account' || !this.cloud) return this.store.remove(id);
    const generation = this.generation;
    return this.enqueue(async () => {
      if (generation !== this.generation) return false;
      try {
        await this.cloud!.remove(id);
        if (generation !== this.generation) return false;
        this.accountDocs = this.accountDocs?.filter(doc => doc.id !== id) ?? null; this.loaded.delete(id);
        return this.store.remove(id);
      } catch { return false; }
    });
  }

  async share(id: string): Promise<string> {
    const doc = this.list().find(doc => doc.id === id);
    if (!doc || !this.cloud || this.verify(doc) !== 'ok') throw new Error('replay unavailable');
    const shareId = await this.cloud.share(doc);
    return `${ORIGIN}/#replay=${encodeURIComponent(shareId)}`;
  }

  /** Without the own side: it is the side of the player who shared the replay, not of the viewer (#2887). */
  async openShared(shareId: string): Promise<ReplayDoc | 'gone'> {
    if (!shareId || !this.cloud) return 'gone';
    try {
      const doc = await this.cloud.loadShared(shareId);
      if (!validateReplayDoc(doc) || this.verify(doc) !== 'ok') return 'gone';
      const { ownSide: _sharer, ...shared } = doc;
      return shared;
    } catch (error) {
      if (error instanceof ReplayRequestError && error.status === 404) return 'gone';
      throw error;
    }
  }

  /**
   * Full re-simulation. Only the final checksum decides: the build stamp is informational, so a doc
   * from an older build still plays while the sim is unchanged. Never throws.
   */
  verify(doc: ReplayDoc): ReplayVerdict {
    try {
      if (!validateReplayDoc(doc)) return 'invalid';
      return checksumMatch(replayMatch(decodeReplay(doc))) === doc.finalChecksum ? 'ok' : 'checksum';
    } catch { return 'invalid'; }
  }
}

/** Keep corrupt remote entries visible and deletable without trusting their render fields. */
function unplayableSummary(row: ReplaySummary): ReplayDoc {
  const pair = (value: unknown): [number, number] => Array.isArray(value) && value.length === 2
    && value.every(n => Number.isSafeInteger(n) && n >= 0) ? [value[0], value[1]] : [0, 0];
  const summary = row.summary && typeof row.summary === 'object' ? row.summary : {};
  const names: [string, string] = Array.isArray(summary.names) && summary.names.length === 2 && summary.names.every(n => typeof n === 'string')
    ? [summary.names[0], summary.names[1]] : ['—', '—'];
  const mode = summary.mode;
  return {
    version: 1, id: row.id, createdAt: row.createdAt, seed: 0,
    rules: { mode: mode === 'bot' || mode === 'bots' || mode === 'online' || mode === 'tournament' ? mode : '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 },
    names, score: pair(summary.score), sets: pair(summary.sets),
    skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['', ''], ['', '']],
    ballStyle: 0, build: '', length: 0, marks: [], finalChecksum: 0,
    body: '!', // Intentionally invalid: this display-only summary must never pass verify or play.
  };
}
