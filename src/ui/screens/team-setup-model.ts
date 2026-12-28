import type { TeamRules } from '../../config/rules';
import { defaultSkinRef } from '../../config/skin';
import type { TeamControl, TeamSeats } from '../../config/team';
import { fallbackColor, type ColorName } from '../../data/colors';
import type { TeamLook, TeamLooks } from '../../profile/team-look';
import type { Place } from '../../sim/types';

export type { TeamControl } from '../../config/team';
/** `person` 0 is the player of this device, 1 to 3 are guests. */
export interface Seat { readonly person: number; readonly control: TeamControl }
/** Who plays each place of the simulation; null = a bot. */
export type LineUp = readonly [Seat | null, Seat | null, Seat | null, Seat | null];

/** The places from left to right: the back ones at the walls, the front ones at the net, where the bots wait too. */
export const ON_SCREEN: readonly Place[] = [0, 2, 3, 1];

export function controlsFor(env: { phone: boolean; tilt: boolean; /** Slots of the connected gamepads. */ pads: readonly number[] }): TeamControl[] {
  const pads = ([1, 2, 3, 4] as const).filter(n => env.pads.includes(n - 1)).map(n => `pad${n}` as const);
  return env.phone ? ['touch', ...(env.tilt ? ['tilt' as const] : []), ...pads] : ['arrows', 'wasd', ...pads];
}

export const startLineUp = (control: TeamControl): LineUp => [null, null, { person: 0, control }, null];
/** The control at each place, for the input layer. */
export const seatsOf = (l: LineUp): TeamSeats => [l[0]?.control ?? null, l[1]?.control ?? null, l[2]?.control ?? null, l[3]?.control ?? null];
export const lineUpOf = (l: LineUp): TeamRules['bots'] => [!l[0], !l[1], !l[2], !l[3]];

/** Touch and tilt are one body: both belong to who holds one of them. */
const same = (a: TeamControl, b: TeamControl): boolean => a === b || (isBody(a) && isBody(b));
const isBody = (c: TeamControl): boolean => c === 'touch' || c === 'tilt';
export const ownerOf = (l: LineUp, control: TeamControl): Seat | null => l.find(s => s && same(s.control, control)) ?? null;

const withSeats = (l: LineUp, change: Partial<Record<Place, Seat | null>>): LineUp => l.map((s, p) => p in change ? change[p as Place]! : s) as unknown as LineUp;
const newPerson = (l: LineUp): number => [0, 1, 2, 3].find(n => !l.some(s => s?.person === n))!;

/** Gives `place` to a bot or to who plays with `to`. Somebody who already has that control comes here and changes places with who was here. */
export function assign(l: LineUp, place: Place, to: TeamControl | 'bot'): LineUp {
  const now = l[place];
  if (to === 'bot') return now && l.filter(Boolean).length > 1 ? withSeats(l, { [place]: null }) : l;
  const owner = ownerOf(l, to);
  if (owner) return withSeats(l, { [l.indexOf(owner)]: now, [place]: { ...owner, control: to } });
  return withSeats(l, { [place]: { person: now ? now.person : newPerson(l), control: to } });
}

/** A person takes the first place of a bot with the jump button of a free control. */
export function join(l: LineUp, control: TeamControl): LineUp {
  const place = ON_SCREEN.find(p => !l[p]);
  return place === undefined || ownerOf(l, control) ? l : withSeats(l, { [place]: { person: newPerson(l), control } });
}

/** Gives the places of gamepads that are not in `controls` any more to bots. The last person stays and plays with the first control there is. */
export function dropLostPads(l: LineUp, controls: readonly TeamControl[]): LineUp {
  const lost = (s: Seat | null): s is Seat => !!s?.control.startsWith('pad') && !controls.includes(s.control);
  if (!l.some(lost)) return l;
  const stays = l.some(s => s && !lost(s)) ? null : l.find(s => s?.person === 0) ?? l.find(lost)!;
  return l.map(s => !lost(s) ? s : s === stays ? { ...s, control: controls[0]! } : null) as unknown as LineUp;
}

/** Colour of each place: cool ones on the left, warm ones on the right, so everybody sees who plays together. */
const PLACE_COLORS: readonly ColorName[] = [
  'Türkis',
  'Rot',
  'Blau',
  'Orange',
];
/** The looks of all places: person 0 as in the profile, a guest plain, a bot with a robot head. */
export function looksOf(l: LineUp, own: TeamLook, names: { guest(person: number): string; bot: string }): TeamLooks {
  return l.map((s, p): TeamLook => {
    if (s?.person === 0) return own;
    const color = PLACE_COLORS[p]!, skin = defaultSkinRef();
    return { name: s ? names.guest(s.person) : names.bot, color: color === own.color ? fallbackColor([...PLACE_COLORS, color]) ?? color : color,
      skin: s ? skin : { ...skin, parts: ['robothead'] } };
  }) as unknown as TeamLooks;
}
