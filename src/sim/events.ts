import type { MatchStats, Side } from './types';

/** Side effects the host performs after `stepMatch`, in emission order. Positions are captured at emission time. */
export type SimEvent =
  | { kind: 'wall' }
  | { kind: 'net' }
  | { kind: 'jump'; idx: Side; x: number }
  | { kind: 'land'; idx: Side; x: number }
  | { kind: 'hit'; idx: Side; smash: boolean; x: number; y: number }
  | { kind: 'point'; winner: Side; reason: string; greedy: boolean; x: number; y: number }
  | { kind: 'setEnd'; winner: Side }
  /** `stats` = copy at game-over time (a same-tick hit by the other blob may still bump the live stats). */
  | { kind: 'gameOver'; winner: Side; stats: MatchStats }
  | { kind: 'nextSet' }
  | { kind: 'countdownTick'; n: number }
  | { kind: 'serveStart' }
  | { kind: 'matchRestarted' }
  | { kind: 'tournamentDue' };
