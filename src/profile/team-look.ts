import type { SkinRef } from '../config/types';
import { defaultSkinRef } from '../config/skin';
import { fallbackColor, type ColorName } from '../data/colors';

/** How one of the four players of a team match (#3000) looks. */
export interface TeamLook { name: string; color: ColorName; skin: SkinRef }
/** One look per place of the simulation. */
export type TeamLooks = readonly [TeamLook, TeamLook, TeamLook, TeamLook];

/** Colour of each place: cool ones on the left, warm ones on the right, so everybody sees who plays together. */
export const PLACE_COLORS: readonly ColorName[] = [
  'Türkis',
  'Rot',
  'Blau',
  'Orange',
];
/** The look of a bot at `place`: a robot head, in the colour of the place unless somebody in `taken` wears it. */
export function botLook(place: number, name: string, taken: readonly ColorName[]): TeamLook {
  const color = PLACE_COLORS[place]!, skin = defaultSkinRef();
  return { name, color: taken.includes(color) ? fallbackColor([...PLACE_COLORS, ...taken]) ?? color : color, skin: { ...skin, parts: ['robothead'] } };
}
