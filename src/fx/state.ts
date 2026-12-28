import type { FxState } from '../config/fx-state';
export type { Particle, ConfettiPiece, Puff, Ripple, FxState } from '../config/fx-state';

export function createFxState(): FxState {
  return { particles: [], confetti: [], puffs: [], ripples: [], flagFlapT: [0, 0], sunFlash: 0, gimmicks: [], actors: [], extra: null, scenery: { seed: 1, tick: 0, hold: false, next: null, draws: null } };
}

/** In-place `arr = arr.filter(pred)`. */
export function retain<T>(arr: T[], pred: (item: T) => boolean): void {
  let j = 0;
  for (let i = 0; i < arr.length; i++) { const it = arr[i]!; if (pred(it)) arr[j++] = it; }
  arr.length = j;
}

/** Legacy `rnd(a, b)`. */
export function rnd(rng: { next(): number }, a: number, b: number): number { return a + rng.next() * (b - a); }
