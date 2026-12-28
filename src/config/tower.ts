import { W } from './constants';

/** Towers of a team match (#3000). Loads with the mode: nothing in the first load imports this file. */

/** Width of the court: drawn at 0.7, it fills the usual screen. */
export const TEAM_W = Math.round(W / 0.7);

/** Take-off speed from a teammate's head as a share of the one from the sand. At full power a tower at the net wins 95 % of matches. */
export const HEAD_JUMP = 0.6;
/** Px between the two foot points up to which the upper one still stands. */
export const HEAD_EDGE = 36;
