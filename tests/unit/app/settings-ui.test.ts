import { expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createSettingsUi } from '../../../src/app/settings-ui';
import { ScreenRouter } from '../../../src/ui/router';
import type { SettingsReturnTarget } from '../../../src/ui/settings-return';

it('yields an invalidated profile to the established onboarding presentation', () => {
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 14 });
  app.session.profile = null; app.session.match.phase = 'menu';
  const router = new ScreenRouter();
  const hosts = Object.fromEntries(['m-settings', 'm-step1', 'm-onboard'].map(id => [id, { hidden: id !== 'm-settings' }]));
  for (const [id, host] of Object.entries(hosts)) router.register({ id, group: 'menu' }, host);
  let token: SettingsReturnTarget | null = { kind: 'screen', screen: 'm-step1', profileIdentity: {} };
  const settings = { el: {} as HTMLElement, def: { id: 'm-settings', group: 'menu' as const }, render() {},
    target: () => token, clear: () => { token = null; }, retarget: (v: SettingsReturnTarget) => { token = v; }, show() {} };
  const screen = { el: {} as HTMLElement, def: { id: 'test', group: 'menu' as const }, render: vi.fn() };
  const openMenu = vi.fn(() => router.show('m-onboard'));
  const ui = createSettingsUi({ app, router, settings,
    menu: { openMenu, closeMenu() {}, showContainer() {}, menuOpen: () => true },
    menuEl: { classList: { contains: () => false } } as unknown as HTMLElement, menuButton: {} as HTMLElement, mainMenu: screen, onlineStatus: screen,
    tournament: { ...screen, host: { hidden: true }, show() {} }, onlinePause: screen,
    controls: { update() {} }, pauseGame() {}, releaseInputs() {},
    doc: { getElementById: () => ({ textContent: '' }) } as unknown as Document,
  });
  ui.syncLifecycle();
  expect(token).toBeNull();
  expect(router.visible()).toBe('m-onboard');
  expect(openMenu).toHaveBeenCalledExactlyOnceWith('start');
});
