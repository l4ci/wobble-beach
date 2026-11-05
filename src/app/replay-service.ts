import type { ReplayDoc } from '../storage/replay-codec';
import type { ReplayStore } from '../storage/replay-store';

/** Match completion is the only recording entry point; listing never mutates match or profile state. */
export class ReplayService {
  /** True while the latest finished match was refused by the store; the replay list tells the player. */
  refused = false;

  constructor(private readonly store: ReplayStore, private readonly now: () => number = Date.now) {}

  onMatchEnd(doc: ReplayDoc): boolean {
    this.refused = !this.store.save({ ...doc, createdAt: this.now() });
    return !this.refused;
  }

  list(): ReplayDoc[] { return this.store.list(); }
}
