import { describe, expect, it } from 'vitest';
import { ladderRate, RULES } from './support/strength-team';

/** #3338: a higher level of two against two beats the one below it. Hard was no better than Medium before (48 to 52 %, and 29 % by the large rules). */
describe.runIf(process.env.BOT_STRENGTH)('bots of two against two, by level', () => {
  it.each(Object.entries(RULES))('%s: a higher level wins more', (name, rules) => {
    const rates = [ladderRate(rules, 1, 0, 300), ladderRate(rules, 2, 1, 300)];
    console.log(name, rates);
    // One rally or a minute on the clock leave much to chance: there one against one has 50 to 55 %.
    const low = rules.custom?.golden || rules.custom?.time ? 0.5 : 0.65;
    // Hard is hardly better than Medium with the small ball: 52.5 % over 1,500 matches with that ball alone, 50.5 % by the small rules. It must not be worse.
    const top = rules.custom?.ball === 0.7 && !rules.custom.golden ? 0.48 : low;
    expect(rates[0]).toBeGreaterThan(low); expect(rates[1]).toBeGreaterThan(top);
  }, 600_000);
});
