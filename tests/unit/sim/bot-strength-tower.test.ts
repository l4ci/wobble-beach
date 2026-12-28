import { describe, expect, it } from 'vitest';
import { towerWins } from './support/strength-tower';

/**
 * #3000: guards the take-off from a head (`HEAD_JUMP`) against a return to full power, and a tower against being worth nothing.
 * It does not prove that 0.6 is fair: a script plays here, not a person. 400 matches gave 61 % at 0.6 and 91 % at full power; the
 * script and bots of the trial gave 69 % at 0.6 on the rules of `sim/tower.ts`. Opt-in like the other strength tests (AGENTS.md, Bot rule).
 */
describe.runIf(process.env.BOT_STRENGTH)('a scripted tower at the net', () => {
  it('wins between 50 % and 85 % of 200 matches against the same team without one', () => {
    const { wins, stood } = towerWins(200, 1000);
    expect(stood).toBeGreaterThan(0.4);
    expect(wins).toBeGreaterThan(0.5);
    expect(wins).toBeLessThan(0.85);
  }, 180_000);
});
