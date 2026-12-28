import { DIFF, type Difficulty } from '../../../../src/config/difficulty';
import { CUSTOM_DEFAULT } from '../../../../src/config/rules';
import { botControl } from '../../../../src/sim/bot';
import { newMatchState, restartMatch, stepMatch } from '../../../../src/sim/match';
import { seededRng } from '../../../../src/sim/rng';
import type { InputFrame, MatchConfig, Side } from '../../../../src/sim/types';
import { cfgFrom } from '../helpers';
import { previousBotControl } from './previous-bot';

/** Difficulty table before #770. The previous bot keeps these values; the new bot reads `DIFF`. */
export const PREVIOUS_DIFF: readonly Difficulty[] = [
  { react: 14, err: 46, jumpP: 0.45, speed: 0.78, name: 'Leicht' },
  { react: 7,  err: 20, jumpP: 0.7,  speed: 0.92, name: 'Mittel' },
  { react: 3,  err: 6,  jumpP: 0.92, speed: 1.0,  name: 'Schwer' },
];

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const MAX_TICKS = 60 * 60 * 20;

/** One seeded bots match, new bot on `side` against the previous bot. Returns true when the new bot wins. */
export function playMatch(level: number, seed: number, side: Side): boolean {
  const cfg: MatchConfig = { ...cfgFrom({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level }), difficulty: DIFF };
  const prev = PREVIOUS_DIFF[level]!, cur = DIFF[level]!;
  const prevCfg: MatchConfig = { ...cfg, difficulty: PREVIOUS_DIFF };
  const drive: typeof botControl = (m, idx, c, rng) => {
    if (idx === side) return botControl(m, idx, c, rng);
    // The match rolls every bot's noise from the new `err`; rescale it to the previous bot's own value.
    const bt = m.bots[idx]!, noise = bt.noise;
    bt.noise = noise * (prev.err / cur.err);
    try { return previousBotControl(m, idx, prevCfg, rng); } finally { bt.noise = noise; }
  };
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
  const rng = seededRng(seed);
  restartMatch(m, cfg, rng);
  for (let f = 0; f < MAX_TICKS; f++) {
    for (const e of stepMatch(m, cfg, [IDLE, IDLE], rng, drive)) if (e.kind === 'gameOver') return e.winner === side;
  }
  throw new Error(`match ${seed} did not end`);
}

/** Share of matches the new bot wins; sides alternate so the court side cancels out. */
export function winRate(level: number, matches: number, seed0 = 1000): number {
  let wins = 0;
  for (let i = 0; i < matches; i++) if (playMatch(level, seed0 + i, (i % 2) as Side)) wins++;
  return wins / matches;
}
