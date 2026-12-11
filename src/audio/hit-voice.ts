/** Audio-local recipe selection. Its source is never the match or cosmetic Rng. */
export interface HitVoice { gain: number; pitch: number; variant: 0 | 1 | 2 }

export function createHitVoice(rand: () => number = () => Math.random()) {
  let previous = -1;
  return (speed: number): HitVoice => {
    const u = Math.max(0, Math.min(1, (Number.isFinite(speed) ? speed : 0) / 24));
    // Select uniformly from all recipes except the last, without rejection loops.
    const pick = Math.floor(rand() * (previous < 0 ? 3 : 2));
    const variant = (previous < 0 ? pick : pick >= previous ? pick + 1 : pick) as 0 | 1 | 2;
    previous = variant;
    const pitch = 2 ** (2 * u / 12) * (1 + (rand() * 2 - 1) * .04);
    const gain = 10 ** ((-12 + 12 * u + (rand() * 2 - 1) * 1.5) / 20);
    return { variant, pitch, gain };
  };
}
