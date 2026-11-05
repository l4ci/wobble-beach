import type { ReplayDoc } from '../storage/replay-codec';
import type { ReplayStore } from '../storage/replay-store';

/** Match completion is the only recording entry point; listing never mutates match or profile state. */
export class ReplayService {
  constructor(private readonly store: ReplayStore, private readonly now: () => number = Date.now) {}

  onMatchEnd(doc: ReplayDoc): boolean {
    return this.store.save({ ...doc, createdAt: this.now() });
  }

  list(): ReplayDoc[] { return this.store.list(); }
}
