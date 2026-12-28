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
