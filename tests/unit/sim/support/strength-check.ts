import { expect, it } from 'vitest';
import { DIFF } from '../../../../src/config/difficulty';
import { winRate } from './strength';

const MATCHES = 400;   // twice the required 200: a single block of 200 swings by about 7 points

/**
 * #770: the wiggling bot must stay as strong as the one before it. Difficulty values are tuned until each level lands in 45 to 55 %.
 * One test file per level calls this, so vitest plays the three levels in parallel workers.
 */
export function strengthTest(level: number): void {
  const name = DIFF[level]!.name;
  it(`${name} wins 45 to 55 % of the seeded matches`, () => {
    const rate = winRate(level, MATCHES);
    console.log(`strength ${name}: ${(rate * 100).toFixed(1)} % over ${MATCHES} matches`);
    expect(rate).toBeGreaterThanOrEqual(0.45);
    expect(rate).toBeLessThanOrEqual(0.55);
  }, 600_000);
}
