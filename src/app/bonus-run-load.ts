import type { BonusRun, BonusRunDeps } from './bonus-run';

/** The course of the Bonus Run (#2976), loaded with its screen or with a stored match of a run. A failed load can be tried again. */
export function bonusRunLoader(deps: () => BonusRunDeps) {
  let course: BonusRun | null = null, loading: Promise<BonusRun> | null = null;
  return {
    course: (): BonusRun | null => course,
    load: (): Promise<BonusRun> => loading ??= import('./bonus-run').then(m => course = m.createBonusRun(deps()), (error: unknown) => { loading = null; throw error; }),
  };
}
