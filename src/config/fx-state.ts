import type { ArenaActor } from './arena-actors';
import type { ArenaExtra } from './arena-extras';
import type { Gimmick, GimmickType, ShellDecoration } from './gimmick-state';

export interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; color: string;
  size?: number; sand?: boolean; drop?: boolean; floor?: number;
  /** Size of a plain (not sand) dot against the usual one; absent is 1. */
  scale?: number;
  /** Thrown up by an animal: painted in the view of the scenery, which the wardrobe camera is closer than. */
  scenery?: true;
}
export interface ConfettiPiece {
  x: number; y: number; vx: number; vy: number; rot: number; vr: number; w: number; h: number; color: string; life: number;
}
export interface Puff { x: number; t: number }
export interface Ripple { x: number; y: number; t: number; scale?: number; scenery?: true }

/** All mutable decor state. Arrays are mutated in place (never reassigned), so the renderer can hold stable references. */
export interface FxState {
  particles: Particle[];
  confetti: ConfettiPiece[];
  puffs: Puff[];
  ripples: Ripple[];
  flagFlapT: [number, number];
  sunFlash: number;
  gimmicks: Gimmick[];
  /** Background actors of the arena that take a turn now. Their turns come from the same scenery plan as the gimmicks. */
  actors: ArenaActor[];
  /** The small figure of the arena in the running match (#2943); null: at rest, or none. */
  extra: ArenaExtra | null;
  /** Still foreground decoration from its own scenery-derived fx stream. */
  shells?: { seed: number; items: ShellDecoration[] };
  /** Cursor into the seeded scenery plan: when the next gimmick enters. */
  scenery: ScenerySource;
}

export interface SceneryDraw {
  /** Zero-based position in the plan. */
  index: number;
  /** Decor tick at which the gimmick enters. */
  atTick: number;
  /** The pool pick before any swap; night and season swaps are applied by `resolveSceneryType`. */
  drawn: GimmickType;
  dir: 1 | -1;
  /** May appear beside one that is already on screen (the old 20% draw). */
  second: boolean;
  /** Seeds the per-type spawn parameters (`GimmickDef.spawn`), so they match on both devices. */
  seed: number;
}
/** Cursor into the plan, kept in `FxState`. The draws are re-derived from `seed`, so a cursor is just numbers and an iterator. */
export interface ScenerySource {
  seed: number;
  /** Decor ticks counted locally; online play passes the match tick instead. */
  tick: number;
  /** Debug fixtures: spawn nothing. */
  hold: boolean;
  next: SceneryDraw | null;
  draws: Generator<SceneryDraw, never> | null;
}
