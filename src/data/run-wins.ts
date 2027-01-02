import type { ProfileStats } from '../config/types';

/*
 * Won matches of the Bonus Run (#3101). A module of its own: the records read it, and the tier table would pull the whole economy in
 * with it.
 */
type RunStats = Pick<ProfileStats, 'secret' | 'runBest'>;
/** The count the next won match adds to. Before the first counted win (#3099) it is the best run, the only trace of the wins since 0.39.0 on the device. */
export const runWinsCounted = (st: RunStats): number => st.secret?.runwins ?? st.runBest ?? 0;
/** The count as shown: never below the best run, which a merge of two devices can keep beside a smaller count. */
/** Whether a Bonus Run was ever played (#3328). `secret.ran` marks a run without a single win; older saves show a run by its wins only. */
export const runPlayed = (st: RunStats | undefined): boolean => !!st && (!!st.secret?.ran || runWinsCounted(st) > 0);
export const runWins = (st: RunStats): number => Math.max(runWinsCounted(st), st.runBest ?? 0);
