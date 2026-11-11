import { readFileSync } from 'node:fs';
import type { InputLog } from '../../src/sim/replay';
import { IDLE, rallyFrom, rulesOf, type GoldenConfig } from './rally';

const load = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../fixtures/golden/${name}`, import.meta.url), 'utf8')) as T;

export function rallyLog(): InputLog {
  return rallyFrom(load<Parameters<typeof rallyFrom>[0]>('rally-2p.json'));
}

/**
 * Seed and rules of the golden bots run, with idle human inputs. Since #770 the fixture is recorded from the
 * sim itself, so this log replays exactly its ticks. Needed because the rally hides the
 * divergence: no tick of rally-2p differs in webkit on native Math, this run does.
 */
export function botsLog(): InputLog {
  const { seed, config, ticks } = load<{ seed: number; config: GoldenConfig; ticks: unknown[] }>('bots-vs-bots.json');
  return { seed, rules: rulesOf(config), frames: ticks.map(() => [IDLE, IDLE] as const) };
}
