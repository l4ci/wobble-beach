import { TEAM_W } from '../config/tower';
import { TEAM_BOTS } from './team-bot';
import { TOWER } from './tower';
import type { TeamCode } from './tower-port';

/** The code of a team match (#3000); loads with the mode and goes to `installTeam`. */
export const TEAM: TeamCode = { w: TEAM_W, tower: TOWER, bots: TEAM_BOTS };
