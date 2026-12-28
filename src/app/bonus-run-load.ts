import { RUN_MAX_STEP } from '../config/run-bonuses';
import type { RunRival } from '../game/run-match';
import { createBonusRunStore } from '../storage/bonus-run';
import type { OpenMatch } from '../storage/open-match';
import type { RunNow } from '../ui/contracts/bonus-run';
import type { BonusRun, BonusRunHost } from './bonus-run';

/** The course of the Bonus Run (#2976), loaded with its screen or with a stored match of a run. A failed load can be tried again. */
export function bonusRunLoader(host: () => BonusRunHost) {
  let course: BonusRun | null = null, loading: Promise<BonusRun> | null = null;
  const load = (): Promise<BonusRun> => loading ??= import('./bonus-run').then(m => course = m.wireBonusRun(host()), (error: unknown) => { loading = null; throw error; });
  /** The run that goes on, read without the course: the home screen does not wait for its code. */
  const now = (): RunNow | null => {
    const { S, kv } = host(), run = course ? course.running() : createBonusRunStore(kv).get(S.profile?.id ?? '')?.run;
    return run ? { wins: run.wins, step: Math.min(run.wins + 1, RUN_MAX_STEP), choose: run.offer !== null } : null;
  };
  return { now, course: (): BonusRun | null => course, load, rival: (open: OpenMatch): Promise<RunRival | null> => load().then(c => c.rivalOf(open)) };
}
