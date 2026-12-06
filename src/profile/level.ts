import { LEVEL_STEP } from '../data/economy';

/** XP at which `level` begins. */
export function thresholdFor(level: number): number { return LEVEL_STEP * (level - 1) ** 2; }
/** Highest level whose threshold is ≤ xp. Derived, never stored. */
export function levelFor(xp: number): number {
  let l = Math.floor(Math.sqrt(Math.max(0, xp) / LEVEL_STEP)) + 1;
  while (thresholdFor(l + 1) <= xp) l++;
  while (l > 1 && thresholdFor(l) > xp) l--;
  return l;
}
