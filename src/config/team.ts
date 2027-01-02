import type { TeamRules } from './rules';
import type { Device } from './types';

/** What one person plays a match of two against two (#3000) with. `pad1` is the gamepad in the first slot of the browser, so one that goes away renumbers nobody. */
export type TeamControl = 'arrows' | 'wasd' | 'touch' | 'tilt' | `pad${1 | 2 | 3 | 4}`;
/** The control at each place of the simulation; null = a bot. */
export type TeamSeats = readonly [TeamControl | null, TeamControl | null, TeamControl | null, TeamControl | null];

export const teamDevice = (c: TeamControl): Device => c.startsWith('pad') ? 'gamepad' : c as Device;
/** The devices of the people on a side, from left to right on the screen. */
export const sideDevices = (seats: TeamSeats, side: 0 | 1): Device[] => (side === 0 ? [seats[0], seats[2]] : [seats[3], seats[1]]).flatMap(c => c ? [teamDevice(c)] : []);
/** The side all people play on by the bots of a line-up; null when there are people on both sides or none. */
export function peopleSide(bots: readonly boolean[]): 0 | 1 | null {
  const left = !bots[0] || !bots[2], right = !bots[1] || !bots[3];
  return left === right ? null : left ? 0 : 1;
}

export type TeamPlace = 0 | 1 | 2 | 3;
/** The places from left to right: the back ones at the walls, the front ones at the net, where the bots wait too. */
export const ON_SCREEN: readonly TeamPlace[] = [0, 2, 3, 1];
/** A team match between two devices: the places of the host and of the guest, and the level of the bots on the other two. */
export interface TeamOnline { readonly seats: readonly [TeamPlace, TeamPlace]; readonly level: number }
/** The line-up of an online team match: who has no seat is a bot. */
export function onlineTeam(v: number, { seats, level }: TeamOnline): TeamRules {
  const bot = (p: TeamPlace): boolean => !seats.includes(p);
  return { v, bots: [bot(0), bot(1), bot(2), bot(3)], online: { seats: [seats[0], seats[1]], level } };
}
/** The side of the court a player of an online match is on; `side` counts from the host. */
export const courtSide = ({ side, rules }: { readonly side: number; readonly rules: { readonly team?: { readonly online?: TeamOnline } } }): 0 | 1 =>
  ((rules.team?.online?.seats[side as 0 | 1] ?? side) & 1) as 0 | 1;
/** Who stood at the net against the player of this device in a team match (#3327); undefined where no place is theirs. */
export function teamRivals(team: Pick<TeamRules, 'bots' | 'own'> | undefined): 'bots' | 'people' | undefined {
  if (!team || team.own === undefined) return undefined;
  const other = team.own & 1 ? 0 : 1;
  return team.bots[other] && team.bots[other + 2] ? 'bots' : 'people';
}
