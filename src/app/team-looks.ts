import { defaultSkinRef } from '../config/skin';
import type { ColorName } from '../data/colors';
import { fallbackColor } from '../data/colors';
import type { TeamLook, TeamLooks } from '../profile/team-look';
import type { Place } from '../sim/types';
import type { LineUp } from '../ui/screens/team-setup-model';

/** Colour of each place: cool ones on the left, warm ones on the right, so everybody sees who plays together. */
const PLACE_COLORS: readonly ColorName[] = ['Türkis', 'Rot', 'Blau', 'Orange'];

interface LookSource {
  /** The player of this device. */
  own: TeamLook;
  guest(person: number): string;
  bot: string;
}
/** How the player at `place` looks: person 0 as in the profile, a guest plain, a bot (null) with a robot head. */
export function teamLook(source: LookSource, person: number | null, place: Place): TeamLook {
  if (person === 0) return source.own;
  const color = PLACE_COLORS[place]!, skin = defaultSkinRef();
  return { name: person === null ? source.bot : source.guest(person), color: color === source.own.color ? fallbackColor([...PLACE_COLORS, color]) ?? color : color,
    skin: person === null ? { ...skin, parts: ['robothead'] } : skin };
}
export const teamLooks = (source: LookSource, l: LineUp): TeamLooks => l.map((s, p) => teamLook(source, s?.person ?? null, p as Place)) as unknown as TeamLooks;

/** Connected gamepads in the order of the browser. */
export const connectedPads = (): Gamepad[] => Array.from(navigator.getGamepads?.() ?? []).filter(p => p !== null);
/** The set-up screen, once it is there, takes the jump press of a free gamepad before the menu does. */
export const teamPad: { take(pad: number): boolean } = { take: () => false };
