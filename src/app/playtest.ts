import { attachMoves } from '../input/moves';
import type { InputApi } from '../input/types';
import { MOVES } from '../sim/moves';
import { installMoves } from '../sim/moves-port';

/** The code only a playtest match needs (#2982): the moves of the simulation and their controls. Loads with the playtest card. */
export function installPlaytest(input: Pick<InputApi, 'installMoves'>, on: () => boolean): void {
  installMoves(MOVES);
  input.installMoves(attachMoves, on);
}
