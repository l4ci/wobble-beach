import { expect, it } from 'vitest';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { loadLang, loadPlaytestTexts, setLang, t } from '../../../src/i18n';
import { controlText, touchLayout } from '../../../src/ui/playtest-controls';

it('the card names the controls of the touch layout the player has (#2982)', async () => {
  await loadLang('en'); setLang('en'); await loadPlaytestTexts();
  const text = (touchJump: 'button' | 'stick') => (['crouch', 'spike', 'dive'] as const).map(m => controlText(m, 'touch', { bindings: DEFAULT_BINDINGS, touchJump }));
  expect(text('button')).toEqual([t('playtest.hold', { key: t('playtest.button') }), t('playtest.twice', { key: t('playtest.jump') }), t('playtest.dirTwice', { key: t('playtest.button') })]);
  expect(text('stick')).toEqual(['Pull the stick down', 'Push the stick up twice', 'Push the stick quickly into a lower corner']);
  expect(touchLayout('stick', ['touch'])).toBe('stick');
  expect(touchLayout('stick', ['tilt']), 'tilt has no stick, so it has the button').toBe('button');
});
