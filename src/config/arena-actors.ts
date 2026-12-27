import type { Arena } from './arenas';

/** Background actors painted into an arena illustration. Each one takes a turn, crosses the scene once and leaves. */
export type ArenaActorId = 'train' | 'wave' | 'toucan' | 'monkey' | 'cableCar' | 'skier' | 'hayBale' | 'lanterns' | 'rover';
export interface ArenaActorDef {
  id: ArenaActorId;
  /** How long one turn lasts. */
  seconds: number;
  /** Only every n-th entry of the scenery plan may give this actor a turn; without it each entry may. */
  every?: number;
}
/** Decor ticks per second: the actors age with the decor, like every gimmick. */
export const ACTOR_TICKS_PER_SECOND = 60;

/**
 * The least rest of the stadium crowd (#2942) between two waves of the scenery plan, and before a wave that a tap starts.
 * The plan is the same on all devices and does not know the taps, so its next wave may follow soon after a wave of a tap.
 */
export const WAVE_BREAK_SECONDS = 60;

/** The actors of each arena. An arena without a row has none. The turn lengths are those of the former endless loops, except for the calmer wave of the stadium. */
export const ARENA_ACTORS: Partial<Record<Arena, readonly ArenaActorDef[]>> = {
  city: [{ id: 'train', seconds: 10.1 }],
  // Entries are at least 14 seconds apart, so five of them hold one wave and `WAVE_BREAK_SECONDS`.
  stadium: [{ id: 'wave', seconds: 9.2, every: 5 }],
  jungle: [{ id: 'toucan', seconds: 9 }, { id: 'monkey', seconds: 4.3 }],
  snow: [{ id: 'cableCar', seconds: 15 }, { id: 'skier', seconds: 6.8 }],
  canyon: [{ id: 'hayBale', seconds: 7.8 }],
  lake: [{ id: 'lanterns', seconds: 11 }],
  moon: [{ id: 'rover', seconds: 13.7 }],
};
export const actorSeconds = (arena: Arena, id: ArenaActorId): number | undefined => ARENA_ACTORS[arena]?.find(a => a.id === id)?.seconds;

/** One running turn. `t` counts decor ticks since the actor entered. */
export interface ArenaActor { id: ArenaActorId; t: number }
