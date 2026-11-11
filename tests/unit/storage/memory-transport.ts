import { wins } from '../../../src/storage/sync-docs';
import type { DocKey, PushResult, SyncDoc } from '../../../packages/shared/src/protocol';
import { TransportError, type SyncEnv, type SyncTransport } from '../../../src/storage/syncing-repository';

/** In-process server: LWW per key via the shared `wins`, a call log and an injectable failure. */
export class MemoryTransport implements SyncTransport {
  readonly server = new Map<DocKey, SyncDoc>();
  readonly pushes: SyncDoc[][] = [];
  /** Cursors the client pulled with, in order. */
  readonly pulls: number[] = [];
  private readonly seqOf = new Map<DocKey, number>();
  private seq = 0;
  /** Thrown by pulls while set. */
  pullFailWith: Error | null = null;
  /** Runs inside pull, before the reply (simulates a slow network). */
  duringPull: (() => Promise<void>) | null = null;
  /** Docs per pull page. */
  pageSize = Infinity;
  /** Thrown by the next pushes while set. */
  failWith: Error | null = null;
  /** Keys the server answers as `invalid` instead of storing (version skew). */
  readonly invalidKeys = new Set<DocKey>();
  /** Pushes with more documents get a 413. */
  maxDocs = Infinity;
  /** Runs inside push, before the reply (simulates a write during the request). */
  duringPush: (() => Promise<void>) | null = null;

  async push(docs: SyncDoc[]): Promise<PushResult> {
    this.pushes.push(docs.map(d => ({ ...d })));
    if (this.failWith) throw this.failWith;
    if (docs.length > this.maxDocs) throw new TransportError('too large', 413);
    await this.duringPush?.();
    const accepted: DocKey[] = [], rejected: SyncDoc[] = [], invalid: DocKey[] = [];
    for (const d of docs) {
      if (this.invalidKeys.has(d.key)) { invalid.push(d.key); continue; }
      const cur = this.server.get(d.key);
      if (!cur || wins(d, cur)) { this.put(d); accepted.push(d.key); } else rejected.push(cur);
    }
    return { accepted, rejected, invalid };
  }

  /** A document stored by someone else (another device): gets the next server sequence number. */
  put(d: SyncDoc): void { this.server.set(d.key, { ...d }); this.seqOf.set(d.key, ++this.seq); }

  async pull(since: number): Promise<{ docs: SyncDoc[]; cursor: number }> {
    this.pulls.push(since);
    if (this.pullFailWith) throw this.pullFailWith;
    await this.duringPull?.();
    const due = [...this.server.values()].filter(d => this.seqOf.get(d.key)! > since)
      .sort((a, b) => this.seqOf.get(a.key)! - this.seqOf.get(b.key)!).slice(0, this.pageSize);
    const cursor = due.length ? this.seqOf.get(due[due.length - 1].key)! : since;
    return { docs: due.map(d => ({ ...d })), cursor };
  }
}

export const netError = () => new TransportError('offline');

/** Manual clock and scheduler: tests drive time explicitly. */
export class FakeEnv implements SyncEnv {
  now = 1000;
  readonly timers: { ms: number; fn: () => void }[] = [];
  clock = () => this.now;
  schedule = (ms: number, fn: () => void) => { this.timers.push({ ms, fn }); };
  /** Fire the oldest pending timer and let its flush settle. */
  async fire(): Promise<number> {
    const t = this.timers.shift();
    if (!t) throw new Error('no timer pending');
    t.fn();
    await new Promise(r => setTimeout(r, 0));
    return t.ms;
  }
}
