import { readFileSync } from 'node:fs';
import type { CustomRules, GameMode } from '../../src/config/rules';
import type { InputLog, ReplayRules } from '../../src/sim/replay';
import type { PlayerInput } from '../../src/sim/types';

interface GoldenConfig { mode: GameMode; level: number; setsMode: 1 | 3; turbo: boolean; custom: CustomRules; MAX_TOUCHES: number; BALL_R: number }

const load = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../fixtures/golden/${name}`, import.meta.url), 'utf8')) as T;
const rules = (c: GoldenConfig): ReplayRules => ({ mode: c.mode, custom: c.custom, turbo: c.turbo, setsMode: c.setsMode, level: c.level, ballR: c.BALL_R, maxTouches: c.MAX_TOUCHES });

/** The golden 2p rally (3000 ticks). Seed as in rally-golden.test.ts: 2p physics draws no randomness. */
export function rallyLog(): InputLog {
  const { config, inputs } = load<{ config: GoldenConfig; inputs: [PlayerInput, PlayerInput][] }>('rally-2p.json');
  return { seed: 1, rules: rules(config), frames: inputs };
}

/**
 * Seed and rules of the golden bots run, with idle human inputs. Not the fixture's tick list: its initial
 * bot draws and the host's quip draws lie outside an InputLog. Needed because the rally hides the
 * divergence: no tick of rally-2p differs in webkit on native Math, this run does.
 */
export function botsLog(): InputLog {
  const { seed, config, ticks } = load<{ seed: number; config: GoldenConfig; ticks: unknown[] }>('bots-vs-bots.json');
  const idle: PlayerInput = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
  return { seed, rules: rules(config), frames: ticks.map(() => [idle, idle] as const) };
}
