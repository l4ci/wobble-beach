import { seededRng, type SeededRng } from '../sim/rng';

/** Runtime cosmetics never draw entropy from the local match's Math.random stream. */
export function createFxRng(seed = crypto.getRandomValues(new Uint32Array(1))[0]!): SeededRng {
  return seededRng(seed);
}
