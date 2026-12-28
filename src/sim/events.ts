import type { Place, Side } from './types';

/** Why a point was scored. The German text lives in `game/hud-text.ts` (D23). */
export type PointWhy = 'ground' | 'touches';

/** Side effects the host performs after `stepMatch`, in emission order. Positions are captured at emission time. */
export type SimEvent =
  | { kind: 'wall' }
  | { kind: 'net' }
  /** Playtest moves (#2982): picture and sound cues only. Here and below `place` = who of the team, given for places 2 and 3 only (#3000). */
  | { kind: 'move'; move: 'swing' | 'spike' | 'weak' | 'soft' | 'dive' | 'slide' | 'down' | 'save'; idx: Side; place?: Place; x: number; y: number }
  | { kind: 'jump'; idx: Side; place?: Place; x: number }
  | { kind: 'land'; idx: Side; place?: Place; x: number }
  | { kind: 'hit'; idx: Side; place?: Place; smash: boolean; x: number; y: number }
  /** `ends` = this point decided a set (more sets to play) or the whole game; absent = rally only. */
  | { kind: 'point'; winner: Side; reason: PointWhy; greedy: boolean; ends?: 'set' | 'game'; x: number; y: number }
  | { kind: 'setEnd'; winner: Side; setNumber: number }
  /** `stats` = copy at game-over time (a same-tick hit by the other blob may still bump the live stats). */
  | { kind: 'gameOver'; winner: Side }
  | { kind: 'nextSet' }
  | { kind: 'countdownTick'; n: number }
  | { kind: 'serveStart' }
  | { kind: 'matchRestarted' }
  | { kind: 'tournamentDue' };
