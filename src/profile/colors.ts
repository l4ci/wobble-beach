import { COLOR_NAMES, FREE_COLORS, type ColorName } from '../data/colors';
import { colorItemId } from '../data/items';
import type { Profile } from '../config/types';

/** Owned player colours in catalogue order; without a profile the free colours apply. */
export function ownedColors(profile: Profile | null): ColorName[] {
  return COLOR_NAMES.filter((name) => FREE_COLORS.includes(name) || (profile?.inventory.includes(colorItemId(name)) ?? false));
}
