import type { InputFrame } from '../sim/types';
import type { InputCore } from './types';

/** The controls of the playtest moves (#2982) as the input layer calls them. `input/moves.ts` holds the code and loads with a playtest. */
export interface MovesInput {
  /** Adds crouch and dive to the frames of this tick. */
  sample(frames: readonly [InputFrame, InputFrame]): readonly [InputFrame, InputFrame];
  /** Follows every poll of the pad that steers `side`. */
  pad(side: number, pad: Gamepad): void;
  /** Shows or hides the touch button; `visible` while a match runs and no menu is open. */
  sync(visible: boolean): void;
}
/** Builds the controls; `on` says whether the running match has the moves. */
export type AttachMoves = (core: InputCore, on: () => boolean) => MovesInput;
