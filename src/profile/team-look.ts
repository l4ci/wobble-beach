import type { SkinRef } from '../config/types';
import type { ColorName } from '../data/colors';

/** How one of the four players of a team match (#3000) looks. */
export interface TeamLook { name: string; color: ColorName; skin: SkinRef }
/** One look per place of the simulation. */
export type TeamLooks = readonly [TeamLook, TeamLook, TeamLook, TeamLook];
