import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y } from '../config/constants';
import { isMovesRules, sameMoves, type MoveNumbers, type MovesRules } from '../config/moves';
import type { SimEvent } from './events';
import type { Rng } from './rng';
import type { BlobState, Control, InputFrame, MatchConfig, MatchState, PerPlace, Place } from './types';

/** The two collision circles of a wobble, each stretched to a capsule by `half` px to both sides. */
export interface Shape { lowY: number; lowR: number; upY: number; upR: number; half: number }
export const STAND: Shape = { lowY: BLOB_LOW_Y, lowR: BLOB_R_LOW, upY: BLOB_UP_Y, upR: BLOB_R_UP, half: 0 };

/**
 * What the simulation asks of the playtest moves (#2982). The core knows only this interface: `sim/moves.ts` holds the code and
 * loads with a playtest. A match without `MatchConfig.moves` takes none of these paths.
 */
export interface MovesSim {
  /** The numbers of this match. */
  readonly n: MoveNumbers;
  /** The same moves with the numbers of other rules. */
  of(r: MovesRules): MovesSim;
  /** Fresh move state at every serve. */
  reset(b: BlobState): void;
  /** Keeps presses that fall into a hit-stop. */
  latch(m: MatchState, cfg: MatchConfig, inputs: Readonly<PerPlace<InputFrame>>): void;
  /** One tick of the move state; returns the control the body follows. */
  control(m: MatchState, place: Place, cfg: MatchConfig, ctl: Control, input: InputFrame, rng: Rng, out: SimEvent[]): Control;
  shape(b: BlobState): Shape;
  /** Before the contact test: a slightly late spike. True while the ball passes the body. */
  passes(m: MatchState, place: Place, cfg: MatchConfig, rallyK: number, out: SimEvent[]): boolean;
  /** Reshapes the speed of a contact. `nx`, `ny` point from the wobble to the ball. */
  hit(m: MatchState, place: Place, cfg: MatchConfig, rallyK: number, nx: number, ny: number, out: SimEvent[]): void;
}

/**
 * Takes the state of the moves off a wobble. The one place that does it: a serve without moves and every copy from a match without
 * them come here, so a playtest leaves nothing behind that a later match would carry in its checksum or its figure.
 */
export function clearMoves(b: BlobState): void {
  if (b.mv) delete b.mv;
  const c = b.cos;
  if (c.low !== undefined || c.long !== undefined || c.cool !== undefined) { delete c.low; delete c.long; delete c.cool; }
}

let installed: MovesSim | null = null, last: { rules: MovesRules; moves: MovesSim } | null = null;
/** Called by whoever plays or checks a playtest match, once `sim/moves.ts` is loaded. */
export function installMoves(moves: MovesSim): void { installed = moves; last = null; }
/** The moves of a match with these rules. Throws rather than play the match with the wrong ones. */
export function movesOf(rules: MovesRules): MovesSim {
  if (!installed || !isMovesRules(rules)) throw new Error(`moves ${JSON.stringify(rules)} are not loaded`);
  // The config of a running match is built again and again: the same rules give the same object.
  if (!last || !sameMoves(last.rules, rules)) last = { rules, moves: installed.of(rules) };
  return last.moves;
}
