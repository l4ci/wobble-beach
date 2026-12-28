import type { SimEvent } from './events';
import type { BlobState, Control, InputFrame, MatchConfig, MatchState, PerPlace, Place } from './types';

/** Moves the body at `place`; `floor` is the y it stands on (the sand if absent), `ask` changes what its player asked for. */
export type MoveBody = (place: Place, floor?: number, ask?: (ctl: Control) => Control) => void;

/**
 * What the simulation asks of the towers of a team match (#3000). The core knows only this interface, as with the moves:
 * `sim/tower.ts` holds the code and loads with the mode.
 */
export interface TowerSim {
  /** Nobody stands on anybody, at every serve. */
  reset(b: BlobState): void;
  /** One tick of all bodies: a carrier takes the upper one along, and who lands on a teammate stays there. */
  move(m: MatchState, cfg: MatchConfig, inputs: Readonly<PerPlace<InputFrame>>, out: SimEvent[], body: MoveBody): void;
  /** Takes whoever stands on `place` along by `dx`. */
  carry(m: MatchState, place: Place, dx: number): void;
}

/** Takes the state of a tower off a wobble: a team match leaves nothing behind that a later match would carry in its checksum. */
export function clearTower(b: BlobState): void { if (b.tw) delete b.tw; }
