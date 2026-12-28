import type { PointWhy, SimEvent } from './events';
import { DEUCE_MARGIN } from '../config/constants';
import { opp } from './side';
import type { MatchConfig, MatchState, Side } from './types';

/** Legacy `pointFor(idx, why, greedy)`. HUD/audio/fx parts are emitted as `point` (then `setEnd` or `gameOver`). */
export function pointFor(m: MatchState, idx: Side, cfg: MatchConfig, out: SimEvent[], why: PointWhy, greedy = false): void {
  if (m.phase !== 'play') return;
  m.score[idx]++;
  m.server = idx;
  const setWon = setWonAt(m.score, cfg, timeUp(m, cfg));
  const need = setsToWin(cfg);
  const ends = setWon ? (m.sets[idx] + 1 >= need ? 'game' : 'set') : undefined;
  out.push({ kind: 'point', winner: idx, reason: why, greedy, ...(ends && { ends }), x: m.ball.x, y: m.ball.y });
  m.phase = 'point'; m.timer = POINT_PAUSE_TICKS;
  m.stats.longest = Math.max(m.stats.longest, m.stats.rally);
  for (const i of [0, 1] as const) m.maxDeficit[i] = Math.max(m.maxDeficit[i], m.score[opp(i)] - m.score[i]);
  if (setWon) {
    m.sets[idx]++; m.setScores.push([m.score[0], m.score[1]]);
    if (m.sets[idx] >= need) gameOverSim(m, idx, cfg, out);
    else { m.phase = 'setend'; m.timer = cfg.setBreakTicks; out.push({ kind: 'setEnd', winner: idx, setNumber: m.setScores.length }); }
  }
}

/** Ticks from a point that does not end a set to the next serve (the `point` phase). */
export const POINT_PAUSE_TICKS = 100;

// Time over (#1695): the clock only runs during a rally, so the point that ends it decides; level, the next point wins.
const timeUp = (m: MatchState, cfg: MatchConfig): boolean => cfg.timeLimit > 0 && m.clock >= cfg.timeLimit;
const setsToWin = (cfg: MatchConfig): number => Math.floor(cfg.sets / 2) + 1;
/** Whether `score` (after the point) wins the set. */
function setWonAt(score: readonly [number, number], cfg: MatchConfig, timeIsUp: boolean): boolean {
  const lead = Math.abs(score[0] - score[1]);
  return (score[0] >= cfg.targetScore || score[1] >= cfg.targetScore) && lead >= (cfg.deuce ? DEUCE_MARGIN : 1)
    || timeIsUp && lead >= 1;
}

/**
 * Sides whose next point would end the match (#2527), by the same rule as `pointFor`. A pure query for presentation
 * (HUD, screen reader); the sim never calls it. Valid between points, not in the set break (the old set's score).
 */
export function matchPointSides(m: MatchState, cfg: MatchConfig): Side[] {
  const up = timeUp(m, cfg), need = setsToWin(cfg);
  return ([0, 1] as const).filter(i => m.sets[i] + 1 >= need
    && setWonAt(i === 0 ? [m.score[0] + 1, m.score[1]] : [m.score[0], m.score[1] + 1], cfg, up));
}

/** Ticks the result board of an ended match stands (`autoRestart`) before the bracket or the next spectator match follows. */
export const overHoldTicks = (mode: MatchConfig['mode']): number => mode === 'tournament' ? 60 * 4 : 60 * 7;

/** State part of legacy `gameOver(idx)`. */
export function gameOverSim(m: MatchState, winner: Side, cfg: MatchConfig, out: SimEvent[]): void {
  const loser: Side = winner === 0 ? 1 : 0;
  m.phase = 'over';
  m.blobs.forEach((b, p) => { if ((p & 1) === loser) b.cos.shrinkT = 110; });
  m.autoRestart = overHoldTicks(cfg.mode);
  out.push({ kind: 'gameOver', winner });
}
