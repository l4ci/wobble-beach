import { DAYTIMES, type Daytime } from '../config/sky';
import type { Rng } from '../sim/rng';

export { DAYTIMES, type Daytime };
/** Weight in sixteenths: 3 each for the four day times, 2 each (1/8) for night and deep night. */
const WEIGHTS: Record<Daytime, number> = { dawn: 3, noon: 3, afternoon: 3, dusk: 3, night: 2, deepnight: 2 };

/** Draws exactly one Rng value. */
export function pickDaytime(rng: Rng): Daytime {
  let k = Math.floor(rng.next() * 16);
  for (const d of DAYTIMES) { if (k < WEIGHTS[d]) return d; k -= WEIGHTS[d]; }
  return 'deepnight';
}

/** Night and deep night: night gimmicks instead of the day choice. */
export const isNight = (d: Daytime): boolean => d === 'night' || d === 'deepnight';
