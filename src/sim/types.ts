import type { Difficulty } from '../config/difficulty';
import type { GameMode } from '../config/rules';

export type Phase = 'menu' | 'countdown' | 'serve' | 'play' | 'point' | 'setend' | 'over' | 'paused' | 'tourney';

export interface PlayerInput { left: boolean; right: boolean; axis: number; jump: boolean; jumpPressed: boolean; dragX: number | null }

export interface Face { type: 'happy' | 'sad'; t: number }

/** Fields read only (or mostly) by rendering/fx. Legacy `mkBlob` left face/shrinkT/landT/atWall undefined;
 *  the initial values below behave identically in every legacy comparison (see task-6 report). */
export interface BlobCosmetic {
  wob: number; wobV: number; sway: number; swayV: number; wobT: number;
  face: Face | null; shrinkT: number; landT: number; atWall: boolean;
}

export interface BlobState extends BlobCosmetic {
  x: number; y: number; vx: number; vy: number; onGround: boolean; cd: number;
  /** Fill colour (hex), as legacy stores it. */
  color: string; light: string; name: string;
}

export interface BallState { x: number; y: number; vx: number; vy: number; ang: number; lastHitBy: number; grounded: boolean }

export type BotPlan = 'flat' | 'lob' | 'wall';
export interface BotState { target: number; noise: number; hitCd: number; plan: BotPlan }

export interface MatchStats { longest: number; rally: number; smashes: [number, number]; faults: [number, number]; touches: [number, number] }

export interface MatchState {
  phase: Phase; frame: number; timer: number; countdownN: number;
  score: [number, number]; sets: [number, number]; touches: [number, number]; server: 0 | 1; hitStop: number;
  blobs: [BlobState, BlobState]; ball: BallState; bots: [BotState, BotState]; stats: MatchStats;
  maxDeficit: [number, number]; playSeconds: number; autoRestart: number; trail: { x: number; y: number }[];
}

export interface MatchConfig {
  mode: GameMode; level: number;
  /** Effective rules (R.effTarget/effSets/effDeuce/gravK). */
  targetScore: number; sets: number; deuce: boolean; gravityK: number;
  /** Legacy globals BALL_R / MAX_TOUCHES (set by applyCustomRules at match start). */
  ballR: number; maxTouches: number;
  isBot: [boolean, boolean]; difficulty: readonly Difficulty[];
  /** Display names (legacy `nameOf(i)`), used for the HUD reason text. */
  names: [string, string];
}

/** Human control (`axis`) or bot control (`left`/`right`); updateBlob prefers `axis` when defined. */
export interface Control { axis?: number; left?: boolean; right?: boolean; jump: boolean; jumpHold: boolean; speed: number }

export type Side = 0 | 1;
