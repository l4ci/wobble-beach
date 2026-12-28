import type { Place } from '../../sim/types';
import type { TeamLook } from '../../profile/team-look';
import type { LineUp } from '../screens/team-setup-model';

/** What the set-up screen of a match of two against two (#3000) needs from the app. */
export interface TeamPorts {
  /** Loads the simulation of four and its controls; the screen waits for it. */
  load(): Promise<void>;
  /** How a person looks at a place: 0 is the player of this device, 1 to 3 are guests. */
  look(person: number, place: Place): TeamLook;
  /** Connected gamepads. */
  pads(): number;
  /** Calls back when a gamepad was connected or removed. */
  padsChanged(redraw: () => void): void;
  /** Asks at each press of the jump button on a gamepad (1 = the first) in a menu; true = the press is used up. */
  padJump(take: (pad: number) => boolean): void;
  start(lineUp: LineUp, level: number): void;
}
