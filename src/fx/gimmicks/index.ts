import { arenaAllows } from '../../config/arena-visitors';
import { seededRng, type Rng } from '../../sim/rng';
import { actorTurn, ageActors, startActor } from '../arena-actors';
import { leaveScene, updateExtra } from '../arena-extras';
import { consumeScenery, peekScenery, resolveSceneryType, type SceneryDraw, type SceneryEntry } from '../scenery-plan';
import { drawDepth, floatAt, setDepth } from '../sea-depth';
import { createShells } from '../shells';
import { retain, type FxState } from '../state';
import type { Gimmick, GimmickDef, GimmickEnv, GimmickLayer, GimmickType, SpawnBase } from './types';

export type { Gimmick, GimmickEnv, GimmickLayer, GimmickOf, GimmickType } from './types';
export { collapseCastle, reactToLanding } from './castle';
export { HULL_COLORS, SAIL_COLORS } from './sail';
export { KITE_COLORS } from './kite';

import { GIMMICKS, SPAWN_POOL } from './table';
export { SEASON_SWAP } from './table';

type MovingGimmick = Extract<Gimmick, { v: number }>;

export type LayerType<L extends GimmickLayer> = { [K in GimmickType]: (typeof GIMMICKS)[K]['layer'] extends L ? K : never }[GimmickType];
/** The def of a gimmick's kind, typed for any gimmick (TS cannot correlate the union with its table row). */
const defOf = (g: Gimmick): GimmickDef<GimmickType> => GIMMICKS[g.type] as GimmickDef<GimmickType>;
function isMoving(g: Gimmick): g is MovingGimmick { return GIMMICKS[g.type].moving; }
const needsSea = (t: GimmickType): boolean => GIMMICKS[t].layer === 'sea';
/** Narrows to the gimmicks drawn in one layer, so each draw switch is exhaustive over just its own types. */
export function inLayer<L extends GimmickLayer>(g: Gimmick, layer: L): g is Extract<Gimmick, { type: LayerType<L> }> { return GIMMICKS[g.type].layer === layer; }

/** The local rules: never two of the same kind, no sea gimmick without the sea effect. */
const refused = (st: FxState, t: GimmickType, env: GimmickEnv): boolean =>
  !arenaAllows(env.arena, t) || st.gimmicks.some(g => g.type === t) || (!env.fx.sea && needsSea(t));

/** Puts one gimmick on screen unless a local rule refuses it. */
function place(st: FxState, t: GimmickType, dir: number, rng: Rng, env: GimmickEnv): void {
  if (refused(st, t, env)) return;
  const base: SpawnBase<GimmickType> = { type: t, dir, t: 0, x: dir > 0 ? env.view.x0 - 120 : env.view.x1 + 120, done: false };
  const g = (GIMMICKS[t] as GimmickDef<GimmickType>).spawn(base, rng, env);
  if (needsSea(t)) setDepth(g, drawDepth(rng), env.arena, env.view);   // the last draw: the fields before it keep their values
  st.gimmicks.push(g);
}

/** The flashy season types a reduced-motion player gets in their night or plain form instead. */
const FLASHY: ReadonlySet<GimmickType> = new Set<GimmickType>(['fireworks', 'fireflies']);
const localType = (r: { type: GimmickType; plainType: GimmickType }, reducedMotion?: boolean): GimmickType =>
  reducedMotion && FLASHY.has(r.type) ? r.plainType : r.type;

/** A forced spawn (debug hook, tests) or a random one drawn from `rng`; scenery during a match comes from the plan (`updateGimmicks`). */
export function spawnGimmick(st: FxState, rng: Rng, env: GimmickEnv, force?: GimmickType): void {
  const drawn = force || SPAWN_POOL[Math.floor(rng.next() * SPAWN_POOL.length)];
  const t = force || localType(resolveSceneryType(drawn, { night: !!env.night, seasons: env.seasons ?? [] }), env.reducedMotion);
  if (refused(st, t, env)) return;   // before the direction draw, so a refusal consumes no spawn-field rng
  place(st, t, rng.next() < 0.5 ? 1 : -1, rng, env);
}

/**
 * Enters the planned gimmick. The type and the spawn parameters come from the plan entry, never from local state; only the
 * local filters in `place` and reduced motion (a plainer type at the same tick) may change what this device shows.
 */
function spawnPlanned(st: FxState, env: GimmickEnv, entry: SceneryEntry): void {
  const t = localType(entry, env.reducedMotion);
  if (st.gimmicks.length === 0 || (st.gimmicks.length === 1 && entry.second)) place(st, t, entry.dir, seededRng(entry.seed), env);
}

const planned = (d: SceneryDraw, env: GimmickEnv): SceneryEntry => ({ ...d, ...resolveSceneryType(d.drawn, { night: !!env.night, seasons: env.seasons ?? [] }) });

/**
 * Nothing is on its way and the plan brings nothing for `ticks`. Entries are at least 14 seconds apart and no turn of an extra is
 * longer, so only the next entry counts.
 */
function sceneFree(st: FxState, env: GimmickEnv, now: number, ticks: number): boolean {
  if (st.gimmicks.length || st.actors.length) return false;
  if (st.scenery.hold) return true;
  const d = peekScenery(st.scenery);
  return d.atTick - now > ticks || (!actorTurn(env.arena, d) && refused(st, localType(planned(d, env), env.reducedMotion), env));
}

/** Entries older than this when a tick first sees them (a jump after a long stall) are dropped, not spawned in a burst. */
const STALE_TICKS = 60;

/**
 * `tick`: the match tick online (re-running a tick spawns nothing twice, rollbacks neither); omitted in local play,
 * where each call counts as one decor tick.
 */
export function updateGimmicks(st: FxState, rng: Rng, env: GimmickEnv, tick?: number): void {
  const { fx, view } = env;
  if (!fx.gimmicks) { st.gimmicks.length = 0; st.actors.length = 0; st.extra = null; return; }
  if (st.shells?.seed !== st.scenery.seed) st.shells = { seed: st.scenery.seed, items: createShells(seededRng(st.scenery.seed ^ 0x5e11), view) };
  if (env.arena || !fx.sea) retain(st.gimmicks, g => arenaAllows(env.arena, g.type) && (fx.sea || !needsSea(g.type)));
  const src = st.scenery;
  const now = tick ?? ++src.tick;
  if (!src.hold) {
    for (let d = peekScenery(src); d.atTick <= now; d = peekScenery(src)) {
      consumeScenery(src);
      if (now - d.atTick < STALE_TICKS) {
        const before = st.gimmicks.length + st.actors.length;
        spawnPlanned(st, env, planned(d, env));
        if (!env.reducedMotion) startActor(st, env.arena, d);   // reduced motion paints no actor, as before
        // The plan is the same on both devices of an online match, so it wins over a turn. An entry that shows nothing here ends none.
        if (st.gimmicks.length + st.actors.length > before) leaveScene(st);
      }
    }
  }
  ageActors(st, env.arena);
  updateExtra(st, rng, env, ticks => sceneFree(st, env, now, ticks));
  const step = { st, rng, fx, view };
  for (const g of st.gimmicks) {
    g.t++;
    floatAt(g, env.shown);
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
