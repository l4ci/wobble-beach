import { expect, it } from 'vitest';
import { DIFF } from '../../../../src/config/difficulty';
import { winRate } from './strength';

// #2158: easy scores 55.25% over 400 matches but 53.35% over 2,000.
// Use the larger seeded sample at every level, with the same 45–55% band.
const MATCHES = 2000;

/**
 * #770: the wiggling bot must stay as strong as the one before it. Difficulty values are tuned until each level lands in 45 to 55 %.
 * One test file per level calls this, so vitest plays the three levels in parallel workers.
 *
 * Opt-in (#2768): 6,000 full matches cost about a minute on three cores, so the default run skips them.
 * Run after every change to the bot or its difficulty values:
 *   BOT_STRENGTH=1 pnpm exec vitest run tests/unit/sim/bot-strength-easy.test.ts tests/unit/sim/bot-strength-medium.test.ts tests/unit/sim/bot-strength-hard.test.ts
 */
export function strengthTest(level: number): void {
  const name = DIFF[level]!.name;
  it.skipIf(process.env.BOT_STRENGTH !== '1')(`${name} wins 45 to 55 % of the seeded matches`, () => {
    const rate = winRate(level, MATCHES);
    console.log(`strength ${name}: ${(rate * 100).toFixed(2)} % over ${MATCHES} matches`);
    expect(rate).toBeGreaterThanOrEqual(0.45);
    expect(rate).toBeLessThanOrEqual(0.55);
  }, 600_000);
}
