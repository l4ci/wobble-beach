import type { SimEvent } from './events';
import type { MatchConfig, MatchState, Side } from './types';

/** Legacy `pointFor(idx, why, greedy)`. HUD/audio/fx parts are emitted as `point` (then `setEnd` or `gameOver`). */
export function pointFor(m: MatchState, idx: Side, cfg: MatchConfig, out: SimEvent[], why: string, greedy = false): void {
  if (m.phase !== 'play') return;
  const other: Side = idx === 0 ? 1 : 0;
  m.score[idx]++;
  m.server = idx;
  out.push({ kind: 'point', winner: idx, reason: why, greedy, x: m.ball.x, y: m.ball.y });
  m.phase = 'point'; m.timer = 100;
  m.stats.longest = Math.max(m.stats.longest, m.stats.rally);
  for (let i = 0; i < 2; i++) m.maxDeficit[i] = Math.max(m.maxDeficit[i], m.score[1 - i] - m.score[i]);
  m.blobs[idx].face = { type: 'happy', t: 85 }; m.blobs[other].face = { type: 'sad', t: 85 };
  const lead = Math.abs(m.score[0] - m.score[1]);
  if ((m.score[0] >= cfg.targetScore || m.score[1] >= cfg.targetScore) && lead >= (cfg.deuce ? 2 : 1)) {
    m.sets[idx]++;
    const need = Math.floor(cfg.sets / 2) + 1;
    if (m.sets[idx] >= need) gameOverSim(m, idx, cfg, out);
    else { m.phase = 'setend'; m.timer = 160; out.push({ kind: 'setEnd', winner: idx }); }
  }
}

/** State part of legacy `gameOver(idx)`. */
export function gameOverSim(m: MatchState, winner: Side, cfg: MatchConfig, out: SimEvent[]): void {
  const loser: Side = winner === 0 ? 1 : 0;
  m.phase = 'over';
  m.blobs[winner].face = { type: 'happy', t: 1e9 }; m.blobs[loser].face = { type: 'sad', t: 1e9 };
  m.blobs[loser].shrinkT = 110;
  m.autoRestart = cfg.mode === 'tournament' ? 60 * 4 : 60 * 7;
  const s = m.stats;
  out.push({ kind: 'gameOver', winner, stats: { longest: s.longest, rally: s.rally, smashes: [...s.smashes], faults: [...s.faults], touches: [...s.touches] } });
}
