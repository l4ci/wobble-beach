import { readFileSync } from 'node:fs';
import { MOVES_STANDARD } from '../../src/config/moves';
import { CUSTOM_DEFAULT } from '../../src/config/rules';
import type { InputLog } from '../../src/sim/replay';
import { seededRng } from '../../src/sim/rng';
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

/** A playtest match against the Hard bot (#3063): the rules carry the standard numbers of the moves, the person presses everything at random. */
export function movesLog(): InputLog {
  const hand = seededRng(11);
  return {
    seed: 7, rules: { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 5, level: 2, moves: MOVES_STANDARD },
    frames: Array.from({ length: 3000 }, () => {
      const jumpPressed = hand.next() < 0.08;
      return [{ ...IDLE, axis: Math.round((hand.next() * 2 - 1) * 8) / 8, jump: jumpPressed || hand.next() < 0.3, jumpPressed, ...(hand.next() < 0.4 && { crouch: true }), ...(hand.next() < 0.05 && { dive: true }) }, IDLE] as const;
    }),
  };
}
