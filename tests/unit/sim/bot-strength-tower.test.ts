import { describe, expect, it } from 'vitest';
import { towerWins } from './support/strength-tower';

/** #3000: a tower at the net must not decide the match. Opt-in like the other strength tests (AGENTS.md, Bot rule). */
describe.runIf(process.env.BOT_STRENGTH)('strength of a tower at the net', () => {
  // 400 matches gave 34 % at the take-off of 0.6 and 83 % at full power, against a team that shares the court well.
  it('wins less than 60 % of 200 matches against the same team without one', () => {
    const { wins, stood } = towerWins(200, 1000);
    expect(stood).toBeGreaterThan(0.4);
    expect(wins).toBeLessThan(0.6);
  }, 180_000);
});
