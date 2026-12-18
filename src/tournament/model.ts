import type { TourPlayerSeed } from '../config/types';
import { CUSTOM_DEFAULT, type CustomRules } from '../config/rules';

export interface TourPlayerStats { games: number; wins: number; points: number; touches: number; smashes: number; faults: number }
export interface TourPlayer extends TourPlayerSeed { stats: TourPlayerStats }

export function newPlayerStats(): TourPlayerStats {
  return { games: 0, wins: 0, points: 0, touches: 0, smashes: 0, faults: 0 };
}

/** 'W' = winner of the source match, 'L' = loser. */
export interface MatchSrc { m: Match; kind: 'W' | 'L' }

/**
 * a/b = player index, null = no player (bye), undefined = not yet determined.
 * srcA/srcB point at the match feeding that slot.
 */
export interface Match {
  a: number | null | undefined;
  b: number | null | undefined;
  srcA: MatchSrc | null;
  srcB: MatchSrc | null;
  winner: number | null;
  done: boolean;
  score: string;
  label: string;
  /** The server ticket this match was played on (#1346); set at the match start, only for a signed-in local match. Not persisted. */
  ticketId?: string;
  /** The match ended by a give-up (#2410): the winner advances but it is no won match for the podium (`PODIUM_MIN_WINS`). */
  givenUp?: boolean;
}

export interface Podium { first: number | null; second: number | null; third: number | null }

/** The match being played right now: resolved players plus the bracket match. */
export interface CurrentMatch { a: TourPlayer; b: TourPlayer; m: Match }

export type TourFormat = 'single' | 'double';
export type TourStage = 'setup' | 'running' | 'done';

export interface LastResult { m: Match; winner: number; loser: number }

export interface Tournament {
  players: TourPlayer[];
  rounds: Match[][];
  lb: Match[][];
  gf: Match[];
  third: Match | null;
  order: Match[];
  format: TourFormat;
  stage: TourStage;
  cur: CurrentMatch | null;
  lastResult: LastResult | null;
  /** The server bracket of the running tournament (#1497): the tickets of its matches name it. Set by the session when a signed-in run starts; cleared by `buildBracket`. Not persisted. */
  bracketId?: string;
  /** The Custom rules this run plays by (#1667): a copy taken by `startRun`, kept by the rematch. Not persisted. */
  rules: CustomRules;
}

export function newTournament(format: TourFormat = 'single'): Tournament {
  return { players: [], rounds: [], lb: [], gf: [], third: null, order: [], format, stage: 'setup', cur: null, lastResult: null, rules: { ...CUSTOM_DEFAULT } };
}
