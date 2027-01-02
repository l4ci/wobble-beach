import type { BotPersonalityId } from '../config/bot-personality';
import type { Difficulty } from '../config/difficulty';
import type { GameMode } from '../config/rules';
import type { RunConfig } from '../config/run-bonuses';
import type { MovesSim } from './moves-port';
import type { TeamBots, TowerSim } from './tower-port';

export type Phase = 'menu' | 'countdown' | 'serve' | 'play' | 'point' | 'setend' | 'over' | 'paused' | 'tourney';

/** One side's input for one tick. Plain booleans and numbers: a log can hold it and a channel can carry it. */
export type InputFrame = Readonly<{ left: boolean; right: boolean; axis: number; jump: boolean; jumpPressed: boolean; dragX: number | null;
  /** Playtest moves only (#2982), present only while true: crouch is held; the one tick that asks for a dive. */
  crouch?: boolean; dive?: boolean }>;

/** Render cosmetics, kept separate from network state (D21). Updated in the physics pass
 *  to preserve legacy order. Legacy left shrinkT/landT/atWall undefined in `mkBlob`;
 *  0/-1/false behave identically in every legacy comparison. */
export interface BlobCosmetic {
  wob: number; wobT: number; sway: number; shrinkT: number; landT: number; atWall: boolean;
  /** Playtest moves (#2982): 0-1 flat, -1..1 long (signed by the slide direction), share of the spike cooldown still to run. */
  low?: number; long?: number; cool?: number;
}

/**
 * Playtest moves (#2982): state per wobble, exists only in a match with `MatchConfig.moves`. Numbers only: the checksum reads them all.
 * `low`/`long` 0-1 shape, `dir` slide direction, `spikeT` ticks left of the spike window, `spent` the one try of this jump is used,
 * `cool` ticks until the next try, `air` ticks since the take-off, `late` pressed in this tick, `press`/`push` jump press and dive kept
 * during a hit-stop, `passT` ticks the ball ignores the body, `diveT` ticks of slide left, `rec` ticks without control,
 * `botRoll` the bot decided about this ball, `botLow` ticks it stays down, `botSave` it decided about a dive for this ball,
 * `wish` ticks a dive asked for in the air still waits for the landing, `wishDir` its direction,
 * `smashes` the side's smash count before the last contact, so a late spike does not count that contact again.
 */
export interface MoveState { low: number; long: number; dir: number; spikeT: number; spent: number; cool: number; air: number; late: number; press: number; push: number; passT: number; diveT: number; rec: number; botRoll: number; botLow: number; botSave: number; wish: number; wishDir: number; smashes: number }

/** Towers of a team match (#3000), numbers for the checksum: 1 while this wobble stands on its teammate; 1 while it carries and has to stay crouched. */
export interface TowerState { on: number; hold: number }

export interface BlobState {
  tw?: TowerState;
  mv?: MoveState;
  x: number; y: number; vx: number; vy: number; onGround: boolean; cd: number;
  wobV: number; swayV: number;
  cos: BlobCosmetic;
  /** Fill colour (hex), as legacy stores it. */
  color: string; light: string; name: string;
}

export interface BallState { x: number; y: number; vx: number; vy: number; ang: number; lastHitBy: number; grounded: boolean }

export type BotPlan = 'flat' | 'lob' | 'wall';
/** `idleT` frames until the next wiggle roll, `wig` the current step offset, `waiting` the ball is not coming to this bot. */
export interface BotState { target: number; noise: number; hitCd: number; plan: BotPlan; idleT: number; wig: number; waiting: boolean }

export interface MatchStats {
  longest: number; rally: number; smashes: [number, number]; faults: [number, number]; touches: [number, number];
  /** Team match only (#3327): what each place did of its side's touches and smashes; the two places of a side add up to the side. */
  places?: PlaceCounts;
}
export interface PlaceCounts { touches: PerPlaceCount; smashes: PerPlaceCount }
export type PerPlaceCount = [number, number, number, number];

/** One entry per place: two, or four in a team match (#3000). */
export type PerPlace<T> = [T, T, ...T[]];

export interface MatchState {
  phase: Phase; frame: number; timer: number; countdownN: number;
  score: [number, number]; sets: [number, number];
  /** Final score of every finished set (the last one too); `score` resets per set. */
  setScores: [number, number][]; touches: [number, number]; server: 0 | 1; hitStop: number;
  blobs: PerPlace<BlobState>; ball: BallState; bots: PerPlace<BotState>; stats: MatchStats;
  maxDeficit: [number, number]; playSeconds: number; autoRestart: number; trail: { x: number; y: number }[];
  /** Ticks of play in the running set under a time limit (#1695); stays 0 without one. */
  clock: number;
}

export interface MatchConfig {
  /** Absent in live configs: current sim. Older recordings preserve their countdown, bot and net behaviour. */
  simVersion?: number;
  mode: GameMode; level: number;
  /** Effective rules (R.effTarget/effSets/effDeuce/gravK). */
  setBreakTicks: number; targetScore: number; sets: number; deuce: boolean; gravityK: number;
  /** Legacy globals BALL_R / MAX_TOUCHES (set by applyCustomRules at match start). */
  ballR: number; maxTouches: number;
  /** y of the net's top edge (#1691), share of speed the ball keeps at a contact (#1692), wobble size factor (#1693). */
  netTop: number; bounceK: number; blobK: number;
  /** Ticks of play per set, 0 = no limit (#1695); whether the leader runs slower (#1696). */
  timeLimit: number; catchUp: boolean;
  /** Whether each touch of a rally speeds the ball up (#1697); factor on the jump take-off speed (#1698). */
  speedUp: boolean; jumpK: number;
  /** The playtest moves (#2982); absent in every other match. */
  moves?: MovesSim;
  /** Bonuses and rival of a Bonus Run match (#2976), read through `runOf`; absent in every other match. */
  run?: RunConfig;
  /** Team match (#3000): width of the court in px, with the net in the middle, its towers and how its bots share the court; absent in every other match. */
  team?: { w: number; tower: TowerSim; bots: TeamBots };
  isBot: PerPlace<boolean>; difficulty: readonly Difficulty[];
  /** Bot personality per place (#1724); `classic` is the bot of before, and what a match without a choice plays. */
  personality: Readonly<PerPlace<BotPersonalityId>>;
  /** Display names (legacy `nameOf(i)`); since #1 the sim no longer reads them, the HUD text is built in game/hud-text.ts. */
  names: [string, string];
}

/** Human control (`axis`) or bot control (`left`/`right`); updateBlob prefers `axis` when defined. */
export interface Control { axis?: number; left?: boolean; right?: boolean; jump: boolean; jumpHold: boolean; speed: number; /** Speed in px per tick that replaces the run (dive). */ dash?: number }

export type Side = 0 | 1;
/** One player on the court. Place `p` plays for side `p & 1`; places 2 and 3 exist only in a team match (#3000). */
export type Place = Side | 2 | 3;
