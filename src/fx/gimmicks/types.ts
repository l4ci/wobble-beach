import type { FxFlags } from '../../config/types';
import type { SeasonId } from '../../data/seasons';
import type { Rng } from '../../sim/rng';
import type { FxState } from '../state';
import type { GimmickOf, GimmickType } from '../../config/gimmick-state';
export type { GimmickBase, GimmickType, Gimmick, GimmickOf } from '../../config/gimmick-state';

export type GimmickLayer = 'sky' | 'sea' | 'sand';

export interface GimmickEnv {
  fx: Pick<FxFlags, 'gimmicks' | 'sea' | 'particles'>;
  view: { x0: number; x1: number; y0: number };
  /** Nachts ersetzt die Zufallsauswahl Möwen/Schwalben/Reiher durch Fledermäuse und die Schildkröte durch einen Igel. */
  night?: boolean;
  seasons?: readonly SeasonId[];
  reducedMotion?: boolean;
}

/** What a kind's tick may touch besides its own gimmick. */
export interface GimmickStep { st: FxState; rng: Rng; fx: GimmickEnv['fx']; view: GimmickEnv['view'] }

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
}
