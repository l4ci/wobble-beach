import { expect, it } from 'vitest';
import type { BotPersonalityId } from '../../../../src/config/bot-personality';
import { DIFF } from '../../../../src/config/difficulty';
import { runBotLevel, type RunRules } from '../../../../src/config/run-bonuses';
import { CUSTOM_DEFAULT } from '../../../../src/config/rules';
import { RUN_STYLES } from '../../../../src/game/run';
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

const STYLE_MATCHES = 600;
/** Mean share of matches the rival of `step` wins with `style` against Easy, Medium and Hard Classic, so that no single pairing decides. */
function styleRate(step: number, style: BotPersonalityId): number {
  let wins = 0;
  for (const reference of DIFF) {
    const base = cfgFrom({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: runBotLevel(step), personality: ['classic', style], run: { v: 1, step, picks: [] } });
    const cfg: MatchConfig = { ...base, difficulty: [reference, reference, reference] };
    for (let i = 0; i < STYLE_MATCHES; i++) if (play(cfg, 7000 + i) === 1) wins++;
  }
  return wins / (DIFF.length * STYLE_MATCHES);
}
/** #2976: whatever style a step draws, its rival is at least as hard as any rival of the step before (one point for the spread of the draw). */
export function styleOrderTest(from: number, to: number): void {
  measured(`the weakest style of rival ${from + 1} to ${to} is no easier than the strongest one before it`, () => {
    let strongest = 0;
    for (let step = from; step <= to; step++) {
      const rates = RUN_STYLES[step - 1]!.map(style => styleRate(step, style));
      console.log(`rival ${step}: ${RUN_STYLES[step - 1]!.map((style, i) => `${style} ${percent(rates[i]!)}`).join(', ')}`);
      if (step > from) expect(Math.min(...rates), `rival ${step}`).toBeGreaterThanOrEqual(strongest - 0.01);
      strongest = Math.max(...rates);
    }
  }, 600_000);
}
