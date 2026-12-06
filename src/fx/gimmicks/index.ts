import { seededRng, type Rng } from '../../sim/rng';
import { consumeScenery, peekScenery, resolveSceneryType, type SceneryEntry } from '../scenery-plan';
import { createShells } from '../shells';
import { retain, type FxState } from '../state';
import type { Gimmick, GimmickDef, GimmickEnv, GimmickLayer, GimmickType, SpawnBase } from './types';

export type { Gimmick, GimmickEnv, GimmickLayer, GimmickOf, GimmickType } from './types';
export { collapseCastle, reactToLanding } from './castle';
export { HULL_COLORS, SAIL_COLORS } from './sail';
export { KITE_COLORS } from './kite';

import { GIMMICKS, NIGHT_SWAP, SEASON_SWAP, SPAWN_POOL } from './table';
export { SEASON_SWAP } from './table';

type MovingGimmick = Extract<Gimmick, { v: number }>;

export type LayerType<L extends GimmickLayer> = { [K in GimmickType]: (typeof GIMMICKS)[K]['layer'] extends L ? K : never }[GimmickType];
/** The def of a gimmick's kind, typed for any gimmick (TS cannot correlate the union with its table row). */
const defOf = (g: Gimmick): GimmickDef<GimmickType> => GIMMICKS[g.type] as GimmickDef<GimmickType>;
function isMoving(g: Gimmick): g is MovingGimmick { return GIMMICKS[g.type].moving; }
const needsSea = (t: GimmickType): boolean => GIMMICKS[t].layer === 'sea';
/** Narrows to the gimmicks drawn in one layer, so each draw switch is exhaustive over just its own types. */
export function inLayer<L extends GimmickLayer>(g: Gimmick, layer: L): g is Extract<Gimmick, { type: LayerType<L> }> { return GIMMICKS[g.type].layer === layer; }

/** Puts one gimmick on screen unless a local rule refuses it: no twin of a kind already out, no sea gimmick without the sea effect. */
function place(st: FxState, t: GimmickType, dir: number, rng: Rng, env: GimmickEnv): void {
  if (st.gimmicks.some(g => g.type === t)) return;    // never two of the same kind
  if (!env.fx.sea && needsSea(t)) return;   // no water gimmicks without the sea
  const base: SpawnBase<GimmickType> = { type: t, dir, t: 0, x: dir > 0 ? env.view.x0 - 120 : env.view.x1 + 120, done: false };
  st.gimmicks.push((GIMMICKS[t] as GimmickDef<GimmickType>).spawn(base, rng, env));
}

/** A forced spawn (debug hook, tests) or a random one drawn from `rng`; scenery during a match comes from the plan (`updateGimmicks`). */
export function spawnGimmick(st: FxState, rng: Rng, env: GimmickEnv, force?: GimmickType): void {
  const drawn = force || SPAWN_POOL[Math.floor(rng.next() * SPAWN_POOL.length)];
  const nightType = !force && env.night ? NIGHT_SWAP[drawn] ?? drawn : drawn;
  let t = nightType;
  if (!force) {
    for (const season of env.seasons ?? []) {
      const swapped = SEASON_SWAP[season][nightType];
      if (swapped) { t = env.reducedMotion && (swapped === 'fireworks' || swapped === 'fireflies') ? nightType : swapped; break; }
    }
  }
  if (st.gimmicks.some(g => g.type === t)) return;
  if (!env.fx.sea && needsSea(t)) return;
  place(st, t, rng.next() < 0.5 ? 1 : -1, rng, env);
}

/**
 * Enters the planned gimmick. The type and the spawn parameters come from the plan entry, never from local state; only the
 * local filters in `place` and reduced motion (a plainer type at the same tick) may change what this device shows.
 */
function spawnPlanned(st: FxState, env: GimmickEnv, entry: SceneryEntry): void {
  const swapped = entry.type === 'fireworks' || entry.type === 'fireflies';
  const t = env.reducedMotion && swapped ? entry.plainType : entry.type;
  if (st.gimmicks.length === 0 || (st.gimmicks.length === 1 && entry.second)) place(st, t, entry.dir, seededRng(entry.seed), env);
}

/** Entries older than this when a tick first sees them (a jump after a long stall) are dropped, not spawned in a burst. */
const STALE_TICKS = 60;

/**
 * `tick`: the match tick online (re-running a tick spawns nothing twice, rollbacks neither); omitted in local play,
 * where each call counts as one decor tick.
 */
export function updateGimmicks(st: FxState, rng: Rng, env: GimmickEnv, tick?: number): void {
  const { fx, view } = env;
  if (!fx.gimmicks) { st.gimmicks.length = 0; return; }
  if (st.shells?.seed !== st.scenery.seed) st.shells = { seed: st.scenery.seed, items: createShells(seededRng(st.scenery.seed ^ 0x5e11), view) };
  if (!fx.sea) retain(st.gimmicks, g => !needsSea(g.type));
  const src = st.scenery;
  const now = tick ?? ++src.tick;
  if (!src.hold) {
    for (let d = peekScenery(src); d.atTick <= now; d = peekScenery(src)) {
      consumeScenery(src);
      if (now - d.atTick < STALE_TICKS) spawnPlanned(st, env, { ...d, ...resolveSceneryType(d.drawn, { night: !!env.night, seasons: env.seasons ?? [] }) });
    }
  }
  const step = { st, rng, fx, view };
  for (const g of st.gimmicks) {
    g.t++;
    if (g.scare! > 0) g.scare!--;
    if (g.wave! > 0) g.wave!--;
    const def = defOf(g);
    if (def.preempt?.(g)) continue;
    if (isMoving(g)) g.x += g.v * g.dir * (def.speed?.(g) ?? 1);
    def.advance?.(g, step);
    if (isMoving(g)) {
      if ('trail' in g) { for (const q of g.trail) q.t++; g.trail = g.trail.filter((q: { t: number }) => q.t < 50); }
      if (g.x < view.x0 - 220 || g.x > view.x1 + 220) g.done = true;
    }
  }
  retain(st.gimmicks, g => !g.done);
}
