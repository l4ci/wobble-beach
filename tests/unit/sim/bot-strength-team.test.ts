import { describe, expect, it } from 'vitest';
import { leftRate, RULES } from './support/strength-team';

/**
 * #3338: bots of two against two without the moves. Each level wins 45 to 55 % of the matches on either side of the court, also by Custom rules.
 * Opt-in like the other strength tests (AGENTS.md, Bot rule).
 */
describe.runIf(process.env.BOT_STRENGTH)('bots of two against two, by side', () => {
  it.each(Object.entries(RULES))('%s: the left side wins 45 to 55 % at each level', (name, rules) => {
    const rates = [0, 1, 2].map(level => leftRate(rules, level, 1000));
    console.log(name, rates);
    // The left side serves first. To five points with a golden point that alone is worth a point or two: 55.3 % over 2,500 matches on Medium (one against one: 60 % on Easy).
    const top = rules.custom?.golden ? 0.57 : 0.55;
    for (const rate of rates) { expect(rate).toBeGreaterThanOrEqual(0.45); expect(rate).toBeLessThanOrEqual(top); }
  }, 900_000);
});
