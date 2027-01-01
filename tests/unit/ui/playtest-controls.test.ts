import { expect, it } from 'vitest';
import { buttonLabel } from '../../../src/config/binding-labels';
import { cloneBindings, DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { loadLang, loadPlaytestTexts, setLang, t } from '../../../src/i18n';
import { controlText, touchLayout } from '../../../src/ui/playtest-controls';

it('the card names the controls of the touch layout the player has (#2982)', async () => {
  await loadLang('en'); setLang('en'); await loadPlaytestTexts();
  const text = (touchJump: 'button' | 'stick') => (['crouch', 'spike', 'dive'] as const).map(m => controlText(m, 'touch', { bindings: DEFAULT_BINDINGS, touchJump }));
  expect(text('button')).toEqual([t('playtest.hold', { key: t('playtest.button') }), t('playtest.twice', { key: t('playtest.jump') }), t('playtest.dirTwice', { key: t('playtest.button') })]);
  expect(text('stick')).toEqual(['Hold the down arrow', 'Press the up arrow twice', 'Tap a lower corner twice']);
  expect((['crouch', 'spike', 'dive'] as const).map(m => controlText(m, 'touch', { bindings: DEFAULT_BINDINGS, touchJump: 'stick', two: true })), 'two people keep the stick')
    .toEqual(['Pull the stick down', 'Push the stick up twice', 'Push the stick quickly into a lower corner']);
  expect(touchLayout('stick', ['touch'])).toBe('stick');
  expect(touchLayout('stick', ['tilt']), 'tilt has no stick, so it has the button').toBe('button');
});

it('the card names a pad button that really crouches (#2982)', async () => {
  await loadLang('en'); setLang('en'); await loadPlaytestTexts();
  const key = (pad: Partial<typeof DEFAULT_BINDINGS.pad>) => { const b = cloneBindings(DEFAULT_BINDINGS); Object.assign(b.pad, pad); return controlText('crouch', 'gamepad', { bindings: b, touchJump: 'button' }); };
  expect(key({})).toBe(t('playtest.hold', { key: 'B' }));
  expect(key({ jump: 1 })).toBe(t('playtest.hold', { key: buttonLabel(13) }));
  expect(key({ jump: 1, jump2: 13 }), 'only the stick is left').toBe(t('playtest.stickHold'));
});
