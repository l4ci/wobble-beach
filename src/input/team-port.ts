import type { Bindings } from '../config/bindings';
import type { TeamSeats } from '../config/team';
import type { InputFrame, PerPlace } from '../sim/types';

/** The input of four places (#3000) as the input layer calls it; `input/team.ts` holds the code and loads with the set-up screen. */
export interface TeamInput {
  /** A key of a person of this match went down or up; false = not ours. */
  key(code: string, down: boolean): boolean;
  /** One frame per place; `pair` as it came outside a team match. Touch and tilt arrive on side 0 of the pair. */
  sample(pair: readonly [InputFrame, InputFrame]): readonly [InputFrame, InputFrame] | Readonly<PerPlace<InputFrame>>;
  clear(): void;
}
export interface TeamInputHost {
  /** Who plays each place with what; null while no team match is selected. The same object for the whole match. */
  seats(): TeamSeats | null;
  /** Whether this match has the moves (#3338); without them their keys and buttons do nothing. */
  moves(): boolean;
  bindings(): Readonly<Bindings>;
  pads(): ArrayLike<Gamepad | null>;
  /** A gamepad of the match went away. */
  padLost(): void;
}
export type CreateTeamInput = (host: TeamInputHost) => TeamInput;
