import { ACTOR_TICKS_PER_SECOND, ARENA_ACTORS, actorSeconds, type ArenaActorId } from '../config/arena-actors';
import type { Arena } from '../config/arenas';
import type { SceneryDraw } from '../config/fx-state';
import type { FxState } from './state';
import { retain } from './state';

/**
 * Which actor, if any, takes a turn at this entry of the scenery plan. A pure function of the entry and the arena, so two devices
 * with the same plan agree, also when one joins late. About half of the entries give a turn; an arena with several actors picks one
 * of them. An actor with `every` is left out at all entries but each n-th one, which guarantees its break.
 * The plan keeps the same entries and ticks: this only reads them.
 */
export function actorTurn(arena: Arena | undefined, entry: Pick<SceneryDraw, 'index' | 'seed'>): ArenaActorId | null {
  const actors = arena && ARENA_ACTORS[arena];
  if (!actors?.length) return null;
  const pick = (entry.seed >>> 7) % (2 * actors.length);
  const actor = actors[pick];
  return actor && entry.index % (actor.every ?? 1) === (actor.every ?? 1) - 1 ? actor.id : null;
}

/** Starts the actor the entry picks, unless the same one is still on its way. */
export function startActor(st: FxState, arena: Arena | undefined, entry: Pick<SceneryDraw, 'index' | 'seed'>): void {
  const id = actorTurn(arena, entry);
  if (id && !st.actors.some(a => a.id === id)) st.actors.push({ id, t: 0 });
}

/** Ages the running turns and drops the finished ones (and the ones of another arena). */
export function ageActors(st: FxState, arena: Arena | undefined): void {
  for (const a of st.actors) a.t++;
  retain(st.actors, a => {
    const seconds = arena === undefined ? undefined : actorSeconds(arena, a.id);
    return seconds !== undefined && a.t < seconds * ACTOR_TICKS_PER_SECOND;   // an actor of another arena has no length and ends
  });
}
