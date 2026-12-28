import type { FxFlags } from '../../config/types';
import type { SeasonId } from '../../data/seasons';
import type { Rng } from '../../sim/rng';
import type { FxState } from '../state';
import type { GimmickOf, GimmickType } from '../../config/gimmick-state';
export type { GimmickBase, GimmickType, Gimmick, GimmickOf } from '../../config/gimmick-state';

export type GimmickLayer = 'sky' | 'sea' | 'sand';

export interface GimmickEnv {
  arena?: import('../../config/arenas').Arena;
  /** The arena painted right now: its water carries the sea gimmicks. Absent while the plain backdrop shows. */
  shown?: import('../../config/arenas').Arena;
  fx: Pick<FxFlags, 'gimmicks' | 'sea' | 'particles'>;
  view: { x0: number; x1: number; y0: number };
  /** At night the random pick swaps gulls/swallows/herons for bats and the turtle for a hedgehog. */
  night?: boolean;
  seasons?: readonly SeasonId[];
  reducedMotion?: boolean;
  /** The running match, for the extra of the arena (#2943); absent: the figure stays at rest. */
  match?: import('../../config/arena-extras').ExtraMatch;
}

/** What a kind's tick may touch besides its own gimmick. */
export interface GimmickStep { st: FxState; rng: Rng; fx: GimmickEnv['fx']; view: GimmickEnv['view'] }

/** One pointer click on the scene, as a kind's `onClick` sees it (world coordinates). */
export interface GimmickClick {
  st: FxState;
  rng: Rng;
  fx: Pick<FxFlags, 'sea' | 'particles'>;
  x: number;
  y: number;
  /** CSS pixels per world unit, including camera zoom. */
  scale: number;
  /** Extra hit margin in world units: wider for touch. */
  pad: number;
  touch: boolean;
  /** Visible world rectangle, when the host knows it. */
  visibleBounds?: { x0: number; x1: number; y0: number; y1: number };
  /** True when the click lies closer than `r` to (x, y). */
  near(x: number, y: number, r: number): boolean;
}

/** Fields of a fresh gimmick that are already drawn: kind, direction, entry x. */
export type SpawnBase<K extends GimmickType> = { type: K; dir: number; t: number; x: number; done: boolean };

/**
 * Everything the fx side knows about one kind: its row in the spawn table, how it spawns and how it ticks
 * (after the shared bookkeeping: age, scare/wave countdown). Drawing lives in `render/gimmicks/<kind>.ts`.
 */
export interface GimmickDef<K extends GimmickType> {
  /** Entries in the random spawn draw; 0 = only by swap or force. */
  weight: number;
  /** Travels along x with `v`. */
  moving: boolean;
  layer: GimmickLayer;
  /** Draws from `rng` in a fixed order: the order is part of the replay. */
  spawn(base: SpawnBase<K>, rng: Rng, env: GimmickEnv): GimmickOf<K>;
  /** Runs first; true skips the rest of this tick (the gimmick is in an end sequence). */
  preempt?(g: GimmickOf<K>): boolean;
  /** Multiplier on the x step of a moving gimmick. Default 1. */
  speed?(g: GimmickOf<K>): number;
  /** Kind-specific tick after the shared x step and before the off-screen check. */
  advance?(g: GimmickOf<K>, c: GimmickStep): void;
  /** Hit test and reaction for a click; true takes the click (no later gimmick, cloud or ground effect). Only live gimmicks are asked. */
  onClick?(g: GimmickOf<K>, c: GimmickClick): boolean;
  /** Asked only after every other kind's `onClick` missed: thin targets (kite strings) yield to gimmick bodies. */
  clickAfterBodies?: true;
}
