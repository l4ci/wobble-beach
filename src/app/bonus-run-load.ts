import type { RunRival } from '../game/run-match';
import type { OpenMatch } from '../storage/open-match';
import type { BonusRun, BonusRunHost } from './bonus-run';

/** The course of the Bonus Run (#2976), loaded with its screen or with a stored match of a run. A failed load can be tried again. */
export function bonusRunLoader(host: () => BonusRunHost) {
  let course: BonusRun | null = null, loading: Promise<BonusRun> | null = null;
  const load = (): Promise<BonusRun> => loading ??= import('./bonus-run').then(m => course = m.wireBonusRun(host()), (error: unknown) => { loading = null; throw error; });
  return { course: (): BonusRun | null => course, load, rival: (open: OpenMatch): Promise<RunRival | null> => load().then(c => c.rivalOf(open)) };
}
