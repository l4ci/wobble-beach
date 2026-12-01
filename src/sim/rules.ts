import type { PointWhy, SimEvent } from './events';
import { DEUCE_MARGIN } from '../config/constants';
import { opp } from './side';
import type { MatchConfig, MatchState, Side } from './types';

/** Legacy `pointFor(idx, why, greedy)`. HUD/audio/fx parts are emitted as `point` (then `setEnd` or `gameOver`). */
export function pointFor(m: MatchState, idx: Side, cfg: MatchConfig, out: SimEvent[], why: PointWhy, greedy = false): void {
  if (m.phase !== 'play') return;
  m.score[idx]++;
  m.server = idx;
  const lead = Math.abs(m.score[0] - m.score[1]);
  // Time over (#1695): the clock only runs during a rally, so the point that ends it decides; level, the next point wins.
  const timeUp = cfg.timeLimit > 0 && m.clock >= cfg.timeLimit;
  const setWon = (m.score[0] >= cfg.targetScore || m.score[1] >= cfg.targetScore) && lead >= (cfg.deuce ? DEUCE_MARGIN : 1)
    || timeUp && lead >= 1;
  const need = Math.floor(cfg.sets / 2) + 1;
  const ends = setWon ? (m.sets[idx] + 1 >= need ? 'game' : 'set') : undefined;
  out.push({ kind: 'point', winner: idx, reason: why, greedy, ...(ends && { ends }), x: m.ball.x, y: m.ball.y });
  m.phase = 'point'; m.timer = 100;
  m.stats.longest = Math.max(m.stats.longest, m.stats.rally);
  for (const i of [0, 1] as const) m.maxDeficit[i] = Math.max(m.maxDeficit[i], m.score[opp(i)] - m.score[i]);
  if (setWon) {
    m.sets[idx]++; m.setScores.push([m.score[0], m.score[1]]);
    if (m.sets[idx] >= need) gameOverSim(m, idx, cfg, out);
    else { m.phase = 'setend'; m.timer = cfg.setBreakTicks; out.push({ kind: 'setEnd', winner: idx, setNumber: m.setScores.length }); }
  }
}

/** State part of legacy `gameOver(idx)`. */
export function gameOverSim(m: MatchState, winner: Side, cfg: MatchConfig, out: SimEvent[]): void {
  const loser: Side = winner === 0 ? 1 : 0;
  m.phase = 'over';
  m.blobs[loser].cos.shrinkT = 110;
  m.autoRestart = cfg.mode === 'tournament' ? 60 * 4 : 60 * 7;
  out.push({ kind: 'gameOver', winner });
}
