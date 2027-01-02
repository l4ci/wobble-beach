import { describe, expect, it } from 'vitest';
import { ladderRate, RULES } from './support/strength-team';

/** #3338: a higher level of two against two beats the one below it. Hard was no better than Medium before (48 to 52 %, and 29 % by the large rules). */
describe.runIf(process.env.BOT_STRENGTH)('bots of two against two, by level', () => {
  it.each(Object.entries(RULES))('%s: a higher level wins more', (name, rules) => {
    const rates = [ladderRate(rules, 1, 0, 300), ladderRate(rules, 2, 1, 300)];
    console.log(name, rates);
    // Five points or a minute on the clock leave much to chance: there one against one has 50 to 55 %.
    expect(Math.min(...rates)).toBeGreaterThan(rules.custom?.golden || rules.custom?.time ? 0.5 : 0.65);
  }, 600_000);
});
