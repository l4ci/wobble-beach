import { expect, it } from 'vitest';
import type { RunRules } from '../../../../src/config/run-bonuses';
import { CUSTOM_DEFAULT } from '../../../../src/config/rules';
import { newMatchState, restartMatch, stepMatch } from '../../../../src/sim/match';
import { seededRng } from '../../../../src/sim/rng';
import type { MatchConfig, Side } from '../../../../src/sim/types';
import { cfgFrom } from '../helpers';
import { IDLE } from '../modifier-support';

const MAX_TICKS = 60 * 60 * 20;

/** The config of match `step` without bonuses, a bot on both sides. */
function stepConfig(step: number): MatchConfig {
  const run: RunRules = { v: 1, step, picks: [] };
  return { ...cfgFrom({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 0, run }) };
}
/** One seeded run match (first to 5) of the bots of `cfg`; returns the winner. */
function play(cfg: MatchConfig, seed: number): Side {
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']), rng = seededRng(seed);
  restartMatch(m, cfg, rng);
  for (let f = 0; f < MAX_TICKS; f++) for (const e of stepMatch(m, cfg, [IDLE, IDLE], rng)) if (e.kind === 'gameOver') return e.winner;
  throw new Error(`match ${seed} did not end`);
}

/** Share of matches the rival of `step` wins against the one before it; sides alternate, and both start at 0. */
export function beatsPrevious(step: number, matches: number, seed0 = 1000): number {
  let wins = 0;
  for (let i = 0; i < matches; i++) {
    const side = (i % 2) as Side, left = stepConfig(side === 0 ? step : step - 1).run!, right = stepConfig(side === 0 ? step - 1 : step).run!;
    const cfg: MatchConfig = { ...stepConfig(step), difficulty: [left.rival!], run: { ...right, size: [left.size[1], right.size[1]], start: [0, 0] } };
    if (play(cfg, seed0 + i) === side) wins++;
  }
  return wins / matches;
}
/** Share of matches the rival of `step` wins from the right, with its points at the start, against rival 10 on the left. */
export function beatsTenth(step: number, matches: number, seed0 = 1000): number {
  const tenth = stepConfig(10).run!, base = stepConfig(step), run = base.run!;
  const cfg: MatchConfig = { ...base, difficulty: [tenth.rival!], run: { ...run, size: [tenth.size[1], run.size[1]] } };
  let wins = 0;
  for (let i = 0; i < matches; i++) if (play(cfg, seed0 + i) === 1) wins++;
  return wins / matches;
}

const measured = it.skipIf(process.env.BOT_STRENGTH !== '1');
const MATCHES = 2000;
const percent = (rate: number) => `${(rate * 100).toFixed(1)} %`;

/** #2976: each rival beats the one before it. Opt-in like the other strength tests (AGENTS.md, Bot rule). */
export function rivalOrderTest(steps: readonly number[]): void {
  measured.each(steps)('rival %i beats the one before it', step => {
    const rate = beatsPrevious(step, MATCHES);
    console.log(`rival ${step} wins ${percent(rate)} against rival ${step - 1}`);
    expect(rate).toBeGreaterThan(0.52);
  }, 600_000);
}
/** #2976: after rival 10 every further point at the start makes the match harder. */
export function lateRivalTest(steps: readonly number[]): void {
  measured('each late rival with one more point at the start wins more', () => {
    const rates = steps.map(step => beatsTenth(step, MATCHES / 2));
    console.log(steps.map((step, i) => `rival ${step}: ${percent(rates[i]!)}`).join(', '));
    rates.slice(1).forEach((rate, i) => expect(rate).toBeGreaterThan(rates[i]! + 0.02));
  }, 600_000);
}
