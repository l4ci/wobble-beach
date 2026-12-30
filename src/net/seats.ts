import type { TeamPlace } from '../config/team';
import { IDLE } from '../sim/input-frame';
import type { InputFrame, PerPlace } from '../sim/types';

/** The inputs of one tick, host first, as the simulation takes them: one per place. */
export type ToPlaces = (pair: readonly [InputFrame, InputFrame]) => Readonly<PerPlace<InputFrame>>;
/** For a match of two against two (#3000): each person's input goes to the own place; the simulation plays the bots. */
export const toSeats = ([host, guest]: readonly [TeamPlace, TeamPlace]): ToPlaces => pair => {
  const at = (p: TeamPlace): InputFrame => p === host ? pair[0] : p === guest ? pair[1] : IDLE;
  return [at(0), at(1), at(2), at(3)];
};
