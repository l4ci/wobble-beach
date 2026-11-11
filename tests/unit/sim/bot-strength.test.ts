import { describe, expect, it } from 'vitest';
import { DIFF } from '../../../src/config/difficulty';
import { winRate } from './support/strength';

const MATCHES = 400;   // twice the required 200: a single block of 200 swings by about 7 points

// #770: the wiggling bot must stay as strong as the one before it. Difficulty values are tuned until each level lands in 45 to 55 %.
describe('bot strength against the previous bot', () => {
  it.each(DIFF.map((d, level) => [d.name, level] as const))('%s wins 45 to 55 % of the seeded matches', (name, level) => {
    const rate = winRate(level, MATCHES);
    console.log(`strength ${name}: ${(rate * 100).toFixed(1)} % over ${MATCHES} matches`);
    expect(rate).toBeGreaterThanOrEqual(0.45);
    expect(rate).toBeLessThanOrEqual(0.55);
  }, 600_000);
});
