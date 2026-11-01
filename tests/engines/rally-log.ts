import { readFileSync } from 'node:fs';
import type { CustomRules, GameMode } from '../../src/config/rules';
import type { InputLog } from '../../src/sim/replay';
import type { PlayerInput } from '../../src/sim/types';

interface RallyFixture {
  config: { mode: GameMode; level: number; setsMode: 1 | 3; turbo: boolean; custom: CustomRules; MAX_TOUCHES: number; BALL_R: number };
  inputs: [PlayerInput, PlayerInput][];
}

/** The golden 2p rally (3000 ticks) as an InputLog. Seed as in rally-golden.test.ts: 2p physics draws no randomness. */
export function rallyLog(): InputLog {
  const { config: c, inputs } = JSON.parse(readFileSync(new URL('../fixtures/golden/rally-2p.json', import.meta.url), 'utf8')) as RallyFixture;
  return {
    seed: 1,
    rules: { mode: c.mode, custom: c.custom, turbo: c.turbo, setsMode: c.setsMode, level: c.level, ballR: c.BALL_R, maxTouches: c.MAX_TOUCHES },
    frames: inputs,
  };
}
