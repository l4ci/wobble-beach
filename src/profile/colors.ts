import { COLOR_NAMES, FREE_COLORS, type ColorName } from '../data/colors';
import { colorItemId } from '../data/items';
import type { Profile } from '../config/types';

/** Besessene Spielerfarben in Katalogreihenfolge; ohne Profil gelten die freien Farben. */
export function ownedColors(profile: Profile | null): ColorName[] {
  return COLOR_NAMES.filter((name) => FREE_COLORS.includes(name) || (profile?.inventory.includes(colorItemId(name)) ?? false));
}

export const isColorOwned = (profile: Profile | null, name: ColorName): boolean => ownedColors(profile).includes(name);
