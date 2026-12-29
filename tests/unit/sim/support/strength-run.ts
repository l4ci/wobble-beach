import { expect, it } from 'vitest';
import type { BotPersonalityId } from '../../../../src/config/bot-personality';
import { DIFF } from '../../../../src/config/difficulty';
import { runBotLevel, runConfig, runVersion, type RunBonusId, type RunRules } from '../../../../src/config/run-bonuses';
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
  const run: RunRules = { v: runVersion(step), step, picks: [] };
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

const all = (levels: Partial<Record<RunBonusId, number>>): RunBonusId[] => (Object.entries(levels) as [RunBonusId, number][]).flatMap(([id, n]) => Array<RunBonusId>(n).fill(id));
const COMMON = { feet: 3, jump: 3, hit: 2, touch: 2, float: 2, start: 2, second: 1, boots: 2, dizzy: 2, slow: 2, feather: 2 };
/** The two largest sets of bonuses: the biggest body does not go with the lowest net or the biggest ball. */
export const FULL_SETS = { body: all({ ...COMMON, body: 3, net: 1, ball: 1 }), ball: all({ ...COMMON, body: 2, net: 2, ball: 2 }) };
/**
 * Share of matches a player with the bonuses `picks` wins against the rival of `step`. The player is a Hard bot of the style that never
 * jumps, the strongest stand-in with these bonuses. It has them all in every match, also where a run has fewer: only the rival differs.
 */
function playerRate(step: number, picks: readonly RunBonusId[], matches: number): number {
  const run = runConfig({ v: 1, step: 60, picks }), rival = runConfig({ v: runVersion(step), step, picks: [] });
  const cfg: MatchConfig = { ...cfgFrom({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 2, personality: ['wall', 'classic'], run: { v: 1, step: 60, picks } }),
    run: { ...run, rival: rival.rival!, size: [run.size[0], rival.size[1]], float: [run.float[0], rival.float[1]], start: [run.start[0], rival.start[1]] } };
  let wins = 0;
  for (let i = 0; i < matches; i++) if (play(cfg, 5000 + i) === 0) wins++;
  return wins / matches;
}
/** #3094: with all bonuses taken, the player wins fewer matches from each of these rivals to the next. */
export function endlessRivalTest(set: keyof typeof FULL_SETS, steps: readonly number[]): void {
  const rates = new Map<number, number>();
  measured.each(steps)(`the player with all bonuses (${set}) against rival %i`, step => {
    const rate = playerRate(step, FULL_SETS[set], MATCHES / 2), before = steps[steps.indexOf(step) - 1];
    rates.set(step, rate);
    console.log(`all bonuses (${set}), rival ${step}: the player wins ${percent(rate)}`);
    if (before !== undefined) expect(rate).toBeLessThan(rates.get(before)!);
  }, 600_000);
}

const STYLE_MATCHES = 600;
/** Mean share of matches the rival of `step` wins with `style` against Easy, Medium and Hard Classic, so that no single pairing decides. */
function styleRate(step: number, style: BotPersonalityId): number {
  let wins = 0;
  for (const reference of DIFF) {
    const base = cfgFrom({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: runBotLevel(step), personality: ['classic', style], run: { v: runVersion(step), step, picks: [] } });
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
