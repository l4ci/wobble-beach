import type { ReplayDoc } from '../storage/replay-codec';
import type { ReplayWatch } from '../ui/contracts/admin';
import type { createAdminService } from './admin-service';
import type { ReplayService } from './replay-service';

interface WatchDeps {
  load: ReturnType<typeof createAdminService>['loadFeedbackReplay'];
  verify: ReplayService['verify'];
  /** The code of two against two, which such a replay needs before it can be checked (#3000). */
  loadTeam(): Promise<unknown>;
  play(doc: ReplayDoc): void;
}
/** Plays the replay a player sent with a bug report (#3096). It goes from the reply to the viewer alone: no store, no list, no link. */
export async function watchFeedbackReplay(d: WatchDeps, id: string, wanted: () => boolean): Promise<ReplayWatch> {
  const loaded = await d.load(id);
  if (typeof loaded === 'string') return loaded;
  const doc = loaded.doc as ReplayDoc;   // `verify` checks the shape
  if ((loaded.doc as Partial<ReplayDoc> | null)?.rules?.team) await d.loadTeam().catch(() => undefined);
  if (!wanted()) return 'stale';
  if (d.verify(doc) !== 'ok') return 'unplayable';
  d.play(doc);
  return 'playing';
}
