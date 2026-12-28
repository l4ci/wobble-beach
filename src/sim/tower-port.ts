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

/** What the bot asks in a team match: how teammates share the court. The code is in `sim/team-bot.ts`. */
export interface TeamBots {
  /** Whether the ball that comes down at `x` in `t` ticks is for the bot at `place`, not for its teammate. */
  isMine(m: MatchState, place: Place, cfg: MatchConfig, x: number, t: number): boolean;
  /** x where it waits. */
  home(m: MatchState, place: Place, cfg: MatchConfig): number;
  /** Px it stands behind a ball that comes down at `x`; `usual` is what its plan asks for. */
  standOff(m: MatchState, place: Place, cfg: MatchConfig, x: number, usual: number): number;
  /** Whether it may go for the ball now, by a dive or a hit in the air. */
  mayPlay(m: MatchState, place: Place, cfg: MatchConfig): boolean;
  /** Whether it may jump for the ball now. */
  mayJump(m: MatchState, place: Place, cfg: MatchConfig): boolean;
}

/** Everything a team match adds to the rules of a match; `sim/team.ts` holds it. */
export interface TeamCode { w: number; tower: TowerSim; bots: TeamBots }

/** Version of the towers and the team bots a match was played with, as its rules record it. */
export const TEAM_VERSION = 1;

let installed: TeamCode | null = null;
/** Called by whoever plays or checks a team match, once `sim/team.ts` is loaded. */
export function installTeam(code: TeamCode): void { installed = code; }
/** The team code of version `v`. Throws rather than play the match as one against one. */
export function teamOf(v: number): TeamCode {
  if (v !== TEAM_VERSION || !installed) throw new Error(`team rules ${v} are not loaded`);
  return installed;
}

/** Takes the state of a tower off a wobble: a team match leaves nothing behind that a later match would carry in its checksum. */
export function clearTower(b: BlobState): void { if (b.tw) delete b.tw; }
