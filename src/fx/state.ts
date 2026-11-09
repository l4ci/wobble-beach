import type { Gimmick } from './gimmicks';
import type { ScenerySource } from './scenery-plan';

export interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; color: string;
  size?: number; sand?: boolean; drop?: boolean; floor?: number;
}
export interface ConfettiPiece {
  x: number; y: number; vx: number; vy: number; rot: number; vr: number; w: number; h: number; color: string; life: number;
}
export interface Puff { x: number; t: number }
export interface Ripple { x: number; y: number; t: number }

/** All mutable decor state. Arrays are mutated in place (never reassigned), so the renderer can hold stable references. */
export interface FxState {
  particles: Particle[];
  confetti: ConfettiPiece[];
  puffs: Puff[];
  ripples: Ripple[];
  flagFlapT: [number, number];
  sunFlash: number;
  gimmicks: Gimmick[];
  /** Cursor into the seeded scenery plan: when the next gimmick enters. */
  scenery: ScenerySource;
}

export function createFxState(): FxState {
  return { particles: [], confetti: [], puffs: [], ripples: [], flagFlapT: [0, 0], sunFlash: 0, gimmicks: [], scenery: { seed: 1, tick: 0, hold: false, next: null, draws: null } };
}

/** In-place `arr = arr.filter(pred)`. */
export function retain<T>(arr: T[], pred: (item: T) => boolean): void {
  let j = 0;
  for (let i = 0; i < arr.length; i++) { const it = arr[i]!; if (pred(it)) arr[j++] = it; }
  arr.length = j;
}

/** Legacy `rnd(a, b)`. */
export function rnd(rng: { next(): number }, a: number, b: number): number { return a + rng.next() * (b - a); }
