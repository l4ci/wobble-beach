import { afterEach, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT, type CustomRules } from '../../../src/config/rules';
import { rulesLine } from '../../../src/ui/components/rules-line';

afterEach(() => setLang('de'));

const line = (over: Partial<CustomRules> = {}, turbo = false, setsMode: 1 | 3 | 5 = 3): string =>
  rulesLine({ turbo, setsMode, custom: { ...CUSTOM_DEFAULT, ...over } });

// #3257 AC-2: the closed line names sets, speed and points of the rules that apply now.
it('names length and speed of the standard rules, not the stored Custom values', () => {
  setLang('en');
  expect(line({ sets: 5, points: 21 })).toMatchInlineSnapshot(`"Best of 3 · Normal · to 15"`);
  expect(line({}, true, 1)).toMatchInlineSnapshot(`"1 set · Turbo · to 10"`);
});
it('names sets, speed and points of the Custom rules and then each change', () => {
  setLang('en');
  expect(line({ on: true }, true, 5)).toMatchInlineSnapshot(`"Custom · 1 set · Speed: Normal (1×) · to 15"`);
  expect(line({ on: true, sets: 3, speed: 1.5, points: 21, gravity: 0.7 })).toMatchInlineSnapshot(`"Custom · Best of 3 · Speed: Hyper (1.5×) · to 21 · Gravity: Moon"`);
});
it('names the golden point in place of a target score', () => {
  setLang('en');
  expect(line({ on: true, golden: true, points: 21 })).toMatchInlineSnapshot(`"Custom · 1 set · Speed: Normal (1×) · Golden point"`);
});
