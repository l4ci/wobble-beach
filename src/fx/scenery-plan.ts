import type { SeasonId } from '../data/seasons';
import { seededRng } from '../sim/rng';
import { NIGHT_SWAP, SEASON_SWAP, SPAWN_POOL } from './gimmicks/table';
import type { GimmickType } from './gimmicks/types';
import type { FxState, SceneryDraw, ScenerySource } from '../config/fx-state';
export type { SceneryDraw, ScenerySource } from '../config/fx-state';

/**
 * The scenery of a match as a pure function of a seed: which gimmick appears when, and every parameter that decides how it looks.
 * Nothing here reads local state (sea effect, reduced motion, gimmicks alive, taps), so two devices with the same seed and sky
 * compute the same list. Reactions and byproducts (splashes, scares) stay on the local fx rng and are not part of it.
 */
export interface SceneryEntry extends SceneryDraw {
  type: GimmickType;
  /** The type without the season swap: what reduced motion shows in place of fireworks and fireflies. */
  plainType: GimmickType;
}
export interface SceneryEnv { night: boolean; seasons: readonly SeasonId[] }

export const FIRST_SCENERY_TICK = 60 * 10;

/** Mixes a constant into the match seed: the scenery needs no random value of its own in the handshake. */
export function sceneryFrom(seed: number): number { return ((seed >>> 0) ^ 0x5ce2e5e1) >>> 0; }

/** The env-independent stream. Draw order per entry is fixed: pool, direction, second, spawn seed, gap. */
export function* sceneryDraws(seed: number): Generator<SceneryDraw, never> {
  const rng = seededRng(seed);
  let atTick = FIRST_SCENERY_TICK;
  for (let index = 0; ; index++) {
    const drawn = SPAWN_POOL[Math.floor(rng.next() * SPAWN_POOL.length)]!;
    const dir = rng.next() < 0.5 ? 1 : -1;
    const second = rng.next() < 0.2;
    const spawnSeed = Math.floor(rng.next() * 0x100000000);
    yield { index, atTick, drawn, dir, second, seed: spawnSeed };
    atTick += Math.round(60 * (14 + rng.next() * 14));
  }
}

/** Night swap first, then the first matching season (the season swap sees the night swap's result), as in the legacy draw. */
export function resolveSceneryType(drawn: GimmickType, env: SceneryEnv): { type: GimmickType; plainType: GimmickType } {
  const plainType = env.night ? NIGHT_SWAP[drawn] ?? drawn : drawn;
  for (const season of env.seasons) {
    const swapped = SEASON_SWAP[season][plainType];
    if (swapped) return { type: swapped, plainType };
  }
  return { type: plainType, plainType };
}

export function* sceneryPlan(seed: number, env: SceneryEnv): Generator<SceneryEntry, never> {
  for (const d of sceneryDraws(seed)) yield { ...d, ...resolveSceneryType(d.drawn, env) };
  throw new Error('unreachable');
}

/** Restarts the plan from `seed` (a new online match, or the boot seed of a local session). */
export function resetScenery(src: ScenerySource, seed: number): void { src.seed = seed; src.tick = 0; src.next = null; src.draws = null; }
/** A new match or rematch: the plan restarts and no actor of the last match keeps running into it. */
export function restartScenery(st: FxState, seed: number): void { resetScenery(st.scenery, seed); st.actors.length = 0; }
/** The next draw not yet consumed. */
export function peekScenery(src: ScenerySource): SceneryDraw {
  src.draws ??= sceneryDraws(src.seed);
  return src.next ??= src.draws.next().value;
}
export function consumeScenery(src: ScenerySource): void { src.next = null; }

/** Checksum over the first `n` entries (FNV-1a over type index, tick, dir, second, seed): what the engines spec compares. */
export function sceneryChecksum(seed: number, env: SceneryEnv, n: number): number {
  let h = 0x811c9dc5;
  const mix = (v: number) => { h = Math.imul(h ^ (v >>> 0), 0x01000193) >>> 0; };
  let i = 0;
  for (const e of sceneryPlan(seed, env)) {
    if (i++ >= n) break;
    mix(e.atTick); mix(e.dir > 0 ? 1 : 2); mix(e.second ? 1 : 0); mix(e.seed);
    for (const c of e.type) mix(c.charCodeAt(0));
  }
  return h;
}
