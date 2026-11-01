import { wins } from '../../../src/storage/sync-docs';
import type { DocKey, PushResult, SyncDoc } from '../../../src/storage/sync-protocol';
import { TransportError, type SyncEnv, type SyncTransport } from '../../../src/storage/syncing-repository';

/** In-process server: LWW per key via the shared `wins`, a call log and an injectable failure. */
export class MemoryTransport implements SyncTransport {
  readonly server = new Map<DocKey, SyncDoc>();
  readonly pushes: SyncDoc[][] = [];
  /** Thrown by the next pushes while set. */
  failWith: Error | null = null;
  /** Pushes with more documents get a 413. */
  maxDocs = Infinity;
  /** Runs inside push, before the reply (simulates a write during the request). */
  duringPush: (() => Promise<void>) | null = null;

  async push(docs: SyncDoc[]): Promise<PushResult> {
    this.pushes.push(docs.map(d => ({ ...d })));
    if (this.failWith) throw this.failWith;
    if (docs.length > this.maxDocs) throw new TransportError('too large', 413);
    await this.duringPush?.();
    const accepted: DocKey[] = [], rejected: SyncDoc[] = [];
    for (const d of docs) {
      const cur = this.server.get(d.key);
      if (!cur || wins(d, cur)) { this.server.set(d.key, d); accepted.push(d.key); } else rejected.push(cur);
    }
    return { accepted, rejected };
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
