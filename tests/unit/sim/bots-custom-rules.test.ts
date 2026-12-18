import { expect, it } from 'vitest';
import { CUSTOM_CHOICES, CUSTOM_DEFAULT, type CustomRules } from '../../../src/config/rules';
import { newMatchState, resetPositions, restartMatch, stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import { cfgFrom } from './helpers';

// #2615: bot versus bot offers every Custom option. Each option, alone, must let two bots finish a match.
const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const MAX_TICKS = 60 * 60 * 20;
type Key = Exclude<keyof CustomRules, 'on'>;
const KEYS = Object.keys(CUSTOM_CHOICES) as Key[];
const cases = KEYS.flatMap(key => (CUSTOM_CHOICES[key] as readonly (number | boolean)[]).map(value => ({ key, value, name: `${key}=${String(value)}` })));

it.each(cases)('$name: two bots finish the match with finite physics', ({ key, value }) => {
  const custom: CustomRules = { ...CUSTOM_DEFAULT, on: true, [key]: value };
  const cfg = cfgFrom({ mode: 'bots', custom, turbo: false, setsMode: 1, level: 1 });
  expect(cfg.isBot).toEqual([true, true]);
  const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
  const rng = seededRng(42);
  restartMatch(match, cfg, rng);
  resetPositions(match, cfg, rng);
  let ticks = 0, finite = true;
  while (ticks < MAX_TICKS && match.phase !== 'over') {
    stepMatch(match, cfg, [IDLE, IDLE], rng);
    ticks++;
    finite = [match.ball.x, match.ball.y, match.ball.vx, match.ball.vy, ...match.blobs.flatMap(b => [b.x, b.y, b.vx, b.vy])].every(Number.isFinite);
    if (!finite) break;
  }
  const info = JSON.stringify({ key, value, ticks, score: match.score, sets: match.sets, phase: match.phase });
  expect(finite, info).toBe(true);
  expect(match.phase, info).toBe('over');
}, 20_000);
