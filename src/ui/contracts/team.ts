import type { TeamRules } from '../../config/rules';
import type { TeamPlace, TeamSeats } from '../../config/team';
import type { TeamLook, TeamLooks } from '../../profile/team-look';

/** A chosen match: everything per place of the simulation, and one level for all bots. */
export interface TeamStart { bots: TeamRules['bots']; seats: TeamSeats; looks: TeamLooks; level: number; /** The place of the player of this device; null when only guests play (#3327). */ own: TeamPlace | null; /** The tab of the PLAY panel that led here. */ from: 'solo' | 'local' }

/** What the set-up screen of a match of two against two (#3000) needs from the app. */
export interface TeamPorts {
  /** Loads the simulation of four and its controls; the screen waits for it. */
  load(): Promise<void>;
  /** The player of this device. */
  own(): TeamLook;
  /** Slots of the connected gamepads in the browser, 0 = the first. */
  pads(): readonly number[];
  /** Calls back when a gamepad was connected or removed. */
  padsChanged(redraw: () => void): void;
  /** Asks at each press of the jump button on a gamepad (1 = the first slot) in a menu; true = the press is used up. */
  padJump(take: (pad: number) => boolean): void;
  start(match: TeamStart): void;
}
