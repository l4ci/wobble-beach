import { DIFF } from '../../../../src/config/difficulty';
import { CUSTOM_DEFAULT, type CustomRules } from '../../../../src/config/rules';
import { botControl } from '../../../../src/sim/bot';
import { stepMatch } from '../../../../src/sim/match';
import type { ReplayRules } from '../../../../src/sim/replay';
import type { MatchConfig } from '../../../../src/sim/types';
import { BOTS, IDLE, IDLE_FOUR, soloConfig, start, teamConfig } from './team';

/** Strength of the bots of two against two without the moves (#3338). */
export const custom = (over: Partial<CustomRules>): Partial<ReplayRules> => ({ custom: { ...CUSTOM_DEFAULT, on: true, ...over } });
export const RULES: Record<string, Partial<ReplayRules>> = {
  'standard': {},
  'Turbo': { turbo: true },
  'Custom, small': custom({ points: 5, ball: 0.7, blob: 0.75, gravity: 0.7 }),
  'Custom, golden point': custom({ golden: true, ball: 0.7, blob: 0.75, gravity: 0.7 }),
  'Custom, large': custom({ points: 10, ball: 1.6, blob: 1.35, gravity: 1.4, touches: 1, net: 1.3 }),
  'Custom, to the clock': custom({ time: 60, speedup: true, jump: 1.25 }),
};
const MAX_TICKS = 60 * 60 * 20;

/** Plays one match; the bots of the left side have the first level, those of the right side the second one. True when the left side wins. */
function leftWins(cfg: MatchConfig, [left, right]: readonly [number, number], seed: number): boolean {
  const { m, rng } = start(cfg, seed), base = DIFF[cfg.level]!.err;
  const drive: typeof botControl = (now, p, c, r) => {
    const level = p & 1 ? right : left, bot = now.bots[p]!, { noise } = bot;
    if (level === c.level) return botControl(now, p, c, r);
    bot.noise = noise * (DIFF[level]!.err / base);   // the match rolled it for the level of its rules
    try { return botControl(now, p, { ...c, level }, r); } finally { bot.noise = noise; }
  };
  const inputs = cfg.team ? IDLE_FOUR : [IDLE, IDLE] as const;
  for (let t = 0; t < MAX_TICKS; t++) for (const e of stepMatch(m, cfg, inputs, rng, drive)) if (e.kind === 'gameOver') return e.winner === 0;
  throw new Error(`match ${seed} did not end`);
}

/** Share of matches the left side wins against the same level. */
export function leftRate(rules: Partial<ReplayRules>, level: number, matches: number, seed0 = 1): number {
  const cfg = teamConfig(BOTS, { ...rules, level });
  let wins = 0;
  for (let i = 0; i < matches; i++) if (leftWins(cfg, [level, level], seed0 + i)) wins++;
  return wins / matches;
}
/** Share of matches `high` wins against `low`, the sides in turn; `team` false = one against one by the same rules. */
export function ladderRate(rules: Partial<ReplayRules>, high: number, low: number, matches: number, team = true, seed0 = 1): number {
  const cfg = (team ? (r: Partial<ReplayRules>) => teamConfig(BOTS, r) : soloConfig)({ ...rules, level: 1 });
  let wins = 0;
  for (let i = 0; i < matches; i++) { const left = i % 2 === 0; if (leftWins(cfg, left ? [high, low] : [low, high], seed0 + i) === left) wins++; }
  return wins / matches;
}
