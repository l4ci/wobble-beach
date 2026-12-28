import { describe, expect, it } from 'vitest';
import { towerWins } from './support/strength-tower';

/**
 * #3000: what a tower at the net is worth with a jump of normal height from a head, which the maintainer chose for the fun of it. The
 * bounds report a change of the rules; they do not say that a tower is fair. A script plays here, not a person. 1,000 matches each gave
 * 91 % against the same script without a tower, and against two Medium bots 27 % with a tower and 4 % without one.
 * Opt-in like the other strength tests (AGENTS.md, Bot rule).
 */
describe.runIf(process.env.BOT_STRENGTH)('a scripted tower at the net', () => {
  it('wins more than 80 % of 200 matches against the same team without one', () => {
    const { wins, stood } = towerWins(200, 1000);
    expect(stood).toBeGreaterThan(0.4);
    expect(wins).toBeGreaterThan(0.8);
  }, 180_000);
  it('wins between 15 % and 40 % of 200 matches against two Medium bots', () => {
    const { wins, stood } = towerWins(200, 1000, { bots: true });
    expect(stood).toBeGreaterThan(0.4);
    expect(wins).toBeGreaterThan(0.15);
    expect(wins).toBeLessThan(0.4);
  }, 180_000);
});
