import type { ProfileStats } from '../config/types';

/**
 * Won matches of the Bonus Run (#3101). Before the first counted one (#3099) it is the best run, the only trace of the wins since
 * 0.39.0 on the device. A module of its own: the records read it, and the tier table would pull the whole economy in with it.
 */
export const runWins = (st: Pick<ProfileStats, 'secret' | 'runBest'>): number => st.secret?.runwins ?? st.runBest ?? 0;
