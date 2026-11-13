import { createFxState } from '../../../src/fx/state';
import { expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createSettingsUi } from '../../../src/app/settings-ui';
import { inMatch } from '../../../src/app/in-match';
import { ScreenRouter } from '../../../src/ui/router';
import type { ScreenId } from '../../../src/config/screens';

it.each(['countdown', 'serve', 'play', 'point', 'setend', 'paused'])('%s counts as in a match', phase => {
  expect(inMatch(phase)).toBe(true);
});
it.each(['menu', 'tourney', 'over'])('%s is not in a match', phase => {
  expect(inMatch(phase)).toBe(false);
});

function cogVisible(phase: string, screen: string, containerVisible: boolean): boolean {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.match.phase = phase as typeof app.session.match.phase;
  app.session.profile = {} as typeof app.session.profile;
  const router = new ScreenRouter();
  router.register({ id: screen as ScreenId, group: 'menu' }, { hidden: false });
  const update = vi.fn();
  const view = { el: {} as HTMLElement, def: { id: 'm-step1' as const, group: 'menu' as const }, render() {} };
  const ui = createSettingsUi({ app, router,
    settings: { ...view, def: { id: 'm-settings' as const, group: 'menu' as const }, target: () => null, clear() {}, retarget() {}, show() {} },
    menu: { openMenu() {}, closeMenu() {}, showContainer() {}, menuOpen: () => containerVisible },
    menuEl: { classList: { contains: () => !containerVisible } } as unknown as HTMLElement, menuButton: {} as HTMLElement,
    mainMenu: view, onlineStatus: view, tournament: { ...view, host: { hidden: true }, show() {} }, onlinePause: view,
    controls: { update }, pauseGame() {}, releaseInputs() {},
    doc: { getElementById: () => ({ textContent: '' }), body: { classList: { toggle() {} } } } as unknown as Document,
  });
  ui.update();
  return update.mock.calls.at(-1)![0].visible;
}

it('hides the settings cog during play and in the pause overlay', () => {
  expect(cogVisible('play', 'm-pause', false)).toBe(false);
  expect(cogVisible('paused', 'm-pause', true)).toBe(false);
});
it('keeps the settings cog on the main menu, setup screens and results', () => {
  expect(cogVisible('menu', 'm-step1', true)).toBe(true);
  expect(cogVisible('menu', 'm-step2', true)).toBe(true);
  expect(cogVisible('over', 'm-pause', false)).toBe(true);
});
