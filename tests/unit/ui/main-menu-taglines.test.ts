import { expect, it } from 'vitest';
import { MAIN_TAGLINES } from '../../../src/ui/screens/main-menu';
import { deMenu } from '../../../src/i18n/lang/de/menu';
import { enMenu } from '../../../src/i18n/lang/en/menu';

const NEW: Array<[string, string, string]> = [
  ['set', 'just one more set', 'nur noch ein Satz'],
  ['ball', 'the ball was in', 'der war drin'],
  ['wind', 'blame the wind', 'der Wind war schuld'],
  ['lag', 'lag is not an excuse', 'Lag ist keine Ausrede'],
  ['controller', 'it\'s not the controller', 'am Controller liegt\'s nicht'],
  ['skill', 'skill issue simulator', 'Skill-Issue-Simulator'],
  ['sport', 'technically a sport', 'technisch gesehen Sport'],
  ['grass', 'touch grass later', 'Rasen anfassen kannst du später'],
  ['sunscreen', 'no sunscreen required', 'ganz ohne Sonnencreme'],
  ['sand', 'sand in places you didn\'t know you had', 'Sand an Stellen, die du nicht kanntest'],
  ['boss', 'your boss thinks you\'re in a meeting', 'dein Chef glaubt, du bist im Meeting'],
  ['abs', '100% wobble, 0% abs', '100 % Wobble, 0 % Sixpack'],
];

it('picks from the four original taglines plus exactly the twelve from the issue', () => {
  expect(MAIN_TAGLINES).toEqual(
    ['lan', 'free', 'again', 'gg', ...NEW.map(n => n[0])].map(k => `menu.main.tagline.${k}`));
});
it('uses the German and English text as written in the issue', () => {
  for (const [k, e, d] of NEW) {
    expect((enMenu as Record<string, string>)[`menu.main.tagline.${k}`]).toBe(e);
    expect((deMenu as Record<string, string>)[`menu.main.tagline.${k}`]).toBe(d);
  }
});
