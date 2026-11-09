import { seededRng, type SeededRng } from '../sim/rng';

export const randomFxSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;

/** Runtime cosmetics never draw entropy from the local match's Math.random stream. */
export function createFxRng(seed = randomFxSeed()): SeededRng {
  return seededRng(seed);
}
