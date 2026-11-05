import { checksumMatch } from '../sim/checksum';
import { replayMatch } from '../sim/replay';
import { decodeReplay, validateReplayDoc, type ReplayDoc } from '../storage/replay-codec';
import type { ReplayStore } from '../storage/replay-store';

export type ReplayVerdict = 'ok' | 'checksum' | 'invalid';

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

  remove(id: string): boolean { return this.store.remove(id); }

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
