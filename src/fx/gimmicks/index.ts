import type { SeasonId } from '../../data/seasons';
import type { Rng } from '../../sim/rng';
import { retain, rnd, type FxState } from '../state';
import { gulls } from './gulls';
import { swallows } from './swallows';
import { heron } from './heron';
import { plane } from './plane';
import { ufo } from './ufo';
import { rocket } from './rocket';
import { satellite } from './satellite';
import { meteor } from './meteor';
import { sail } from './sail';
import { row } from './row';
import { cruise } from './cruise';
import { fish } from './fish';
import { worm } from './worm';
import { crab } from './crab';
import { turtle } from './turtle';
import { kite } from './kite';
import { dolphin } from './dolphin';
import { whale } from './whale';
import { castle } from './castle';
import { seal } from './seal';
import { bats } from './bats';
import { hedgehog } from './hedgehog';
import { pumpkins } from './pumpkins';
import { fireworks } from './fireworks';
import { heartBirds } from './heartBirds';
import { rainbow } from './rainbow';
import { fireflies } from './fireflies';
import { santa } from './santa';
import { partyCrab } from './partyCrab';
import { bunny } from './bunny';
import { snowman } from './snowman';
import type { Gimmick, GimmickDef, GimmickEnv, GimmickLayer, GimmickType, SpawnBase } from './types';

export type { Gimmick, GimmickEnv, GimmickLayer, GimmickOf, GimmickType } from './types';
export { collapseCastle, reactToLanding } from './castle';
export { HULL_COLORS, SAIL_COLORS } from './sail';
export { KITE_COLORS } from './kite';

type MovingGimmick = Extract<Gimmick, { v: number }>;

/**
 * One row per type, in the legacy spawn-list order: it fixes which type a given `rng.next()` picks, so keep it.
 * Types with weight 0 appear only through NIGHT_SWAP, SEASON_SWAP or a forced spawn; adding them to the day pool would change the legacy draw.
 * Sea gimmicks need the sea effect.
 */
export const GIMMICKS = {
  gulls,
  swallows,
  heron,
  plane,
  ufo,
  rocket,
  satellite,
  meteor,
  sail,
  row,
  cruise,
  fish,
  worm,
  crab,
  turtle,
  kite,
  dolphin,
  whale,
  castle,
  seal,
  bats,
  hedgehog,
  pumpkins,
  fireworks,
  heartBirds,
  rainbow,
  fireflies,
  santa,
  partyCrab,
  bunny,
  snowman,
} satisfies { [K in GimmickType]: GimmickDef<K> };

/** Nacht-Ersatz, nach dem unveränderten Tag-Zug angewendet: der `rng.next()`-Verbrauch bleibt wie bei Tag. */
const NIGHT_SWAP: Partial<Record<GimmickType, GimmickType>> = { gulls: 'bats', swallows: 'bats', heron: 'bats', turtle: 'hedgehog' };
/** Applied after the night swap without drawing another random value. Forced spawns bypass both tables. */
export const SEASON_SWAP: Record<SeasonId, Partial<Record<GimmickType, GimmickType>>> = {
  newYear: { rocket: 'fireworks', crab: 'partyCrab' }, valentine: { gulls: 'heartBirds' },
  stPatrick: { kite: 'rainbow' }, easter: { turtle: 'bunny' }, midsummer: { bats: 'fireflies' },
  halloween: { castle: 'pumpkins', heron: 'bats' }, christmas: { plane: 'santa' }, winter: { seal: 'snowman' },
};
export type LayerType<L extends GimmickLayer> = { [K in GimmickType]: (typeof GIMMICKS)[K]['layer'] extends L ? K : never }[GimmickType];
const SPAWN_POOL = (Object.keys(GIMMICKS) as GimmickType[]).flatMap(t => Array<GimmickType>(GIMMICKS[t].weight).fill(t));
/** The def of a gimmick's kind, typed for any gimmick (TS cannot correlate the union with its table row). */
const defOf = (g: Gimmick): GimmickDef<GimmickType> => GIMMICKS[g.type] as GimmickDef<GimmickType>;
function isMoving(g: Gimmick): g is MovingGimmick { return GIMMICKS[g.type].moving; }
const needsSea = (t: GimmickType): boolean => GIMMICKS[t].layer === 'sea';
/** Narrows to the gimmicks drawn in one layer, so each draw switch is exhaustive over just its own types. */
export function inLayer<L extends GimmickLayer>(g: Gimmick, layer: L): g is Extract<Gimmick, { type: LayerType<L> }> { return GIMMICKS[g.type].layer === layer; }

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
  if (st.gimmicks.some(g => g.type === t)) return;    // nicht zweimal dasselbe
  if (!env.fx.sea && needsSea(t)) return;   // ohne Meer keine Wasser-Gimmicks
  const dir = rng.next() < 0.5 ? 1 : -1;
  const base: SpawnBase<GimmickType> = { type: t, dir, t: 0, x: dir > 0 ? env.view.x0 - 120 : env.view.x1 + 120, done: false };
  st.gimmicks.push((GIMMICKS[t] as GimmickDef<GimmickType>).spawn(base, rng, env));
}

export function updateGimmicks(st: FxState, rng: Rng, env: GimmickEnv): void {
  const { fx, view } = env;
  if (!fx.gimmicks) { st.gimmicks.length = 0; return; }
  if (!fx.sea) retain(st.gimmicks, g => !needsSea(g.type));
  if (--st.nextGimmick <= 0) {
    // meist nur eins auf einmal; ein zweites nur selten, nie ein drittes
    if (st.gimmicks.length === 0 || (st.gimmicks.length === 1 && rng.next() < 0.2)) spawnGimmick(st, rng, env);
    st.nextGimmick = 60 * rnd(rng, 14, 28);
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
