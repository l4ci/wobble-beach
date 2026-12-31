import { createFxState } from '../../../src/fx/state';
import { expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createSettingsUi } from '../../../src/app/settings-ui';
import { ScreenRouter, createHomeReturn } from '../../../src/ui/router';
import type { SettingsReturnTarget } from '../../../src/ui/settings-return';
import type { ScreenId } from '../../../src/config/screens';

// `late`: the card's code arrives after the start (#2951), so its handle answers "no origin" while the adapter is built.
it.each([{ late: false }, { late: true }])('yields an invalidated profile to the established onboarding presentation (card late: $late)', ({ late }) => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.profile = null; app.session.match.phase = 'menu';
  const router = new ScreenRouter();
  const hosts = Object.fromEntries(['m-settings', 'm-step1', 'm-onboard'].map(id => [id, { hidden: id !== 'm-settings' }]));
  for (const [id, host] of Object.entries(hosts)) router.register({ id: id as ScreenId, group: 'menu' }, host);
  let token: SettingsReturnTarget | null = { kind: 'screen', screen: 'm-step1', profileIdentity: {} };
  const settings = { el: {} as HTMLElement, def: { id: 'm-settings' as const, group: 'menu' as const }, render() {},
    target: () => token, clear: () => { token = null; }, openTab() {}, retarget: (v: SettingsReturnTarget) => { token = v; }, show() {} };
  const there = { ...settings };
  if (late) Object.assign(settings, { target: () => null, clear() {}, openTab() {}, retarget() {} });
  const screen = { el: {} as HTMLElement, def: { id: 'm-sub' as const, group: 'menu' as const }, render: vi.fn() };
  const openMenu = vi.fn(() => router.show('m-onboard'));
  const ui = createSettingsUi({ app, router, home: { title() {} }, settings,
    menu: { openMenu, closeMenu() {}, showContainer() {}, menuOpen: () => true },
    menuEl: { classList: { contains: () => false } } as unknown as HTMLElement, menuButton: {} as HTMLElement, mainMenu: screen, onlineStatus: { open: vi.fn() }, screens: new Map(),
    tournament: { ...screen, host: { hidden: true }, show() {} }, onlinePause: screen,
    controls: { update() {} }, pauseGame() {}, releaseInputs() {},
    doc: { getElementById: () => ({ textContent: '' }) } as unknown as Document,
  });
  Object.assign(settings, there);
  ui.syncLifecycle();
  expect(token).toBeNull();
  expect(router.visible()).toBe('m-onboard');
  expect(openMenu).toHaveBeenCalledExactlyOnceWith('start');
});

function playerBackFixture(token: SettingsReturnTarget | null) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.match.phase = 'menu';
  const router = new ScreenRouter();
  const hosts = Object.fromEntries(['m-settings', 'm-step1', 'm-profile'].map(id => [id, { hidden: id !== 'm-profile' }]));
  for (const [id, host] of Object.entries(hosts)) router.register({ id: id as ScreenId, group: 'menu' }, host);
  const title = { textContent: '' };
  const focus = vi.fn();
  const show = vi.fn();
  const querySelector = vi.fn(() => ({ focus }));
  const settings = { el: { querySelector } as unknown as HTMLElement, def: { id: 'm-settings' as const, group: 'menu' as const }, render: vi.fn(),
    target: () => token, clear: () => { token = null; }, openTab() {}, retarget: (v: SettingsReturnTarget) => { token = v; }, show };
  const mainMenu = { el: {} as HTMLElement, def: { id: 'm-step1' as const, group: 'menu' as const }, render: vi.fn() };
  const screen = { el: {} as HTMLElement, def: { id: 'm-sub' as const, group: 'menu' as const }, render: vi.fn() };
  const home = createHomeReturn({ router, render: () => {}, setTitle: t => { title.textContent = t; }, replay: () => {} });
  const ui = createSettingsUi({ app, router, home, settings,
    menu: { openMenu() {}, closeMenu() {}, showContainer() {}, menuOpen: () => true },
    menuEl: { classList: { contains: () => false } } as unknown as HTMLElement, menuButton: {} as HTMLElement, mainMenu, onlineStatus: { open: vi.fn() }, screens: new Map(),
    tournament: { ...screen, host: { hidden: true }, show() {} }, onlinePause: screen,
    controls: { update() {} }, pauseGame() {}, releaseInputs() {},
    doc: { getElementById: () => title, body: { classList: { toggle() {} } } } as unknown as Document,
  });
  return { ui, router, settings, mainMenu, title, show, querySelector, focus, target: () => token };
}

it('Profile Close returns to Settings when a Settings origin is set', () => {
  const f = playerBackFixture({ kind: 'screen', screen: 'm-step1', profileIdentity: {} });
  f.ui.backFromPlayer();
  expect(f.router.visible()).toBe('m-settings');
  expect(f.settings.render).toHaveBeenCalled();
  expect(f.target()).not.toBeNull();
});

it('Profile Close puts focus on the selected Settings tab, not the first button', () => {
  const f = playerBackFixture({ kind: 'screen', screen: 'm-step1', profileIdentity: {} });
  f.ui.backFromPlayer();
  expect(f.querySelector).toHaveBeenCalledWith('[role=tab][aria-selected=true]');
  expect(f.focus).toHaveBeenCalledOnce();
});

it('Profile Close returns to the main menu on the bare menu without seeding Settings', () => {
  const f = playerBackFixture(null);
  f.ui.backFromPlayer();
  expect(f.router.visible()).toBe('m-step1');
  expect(f.mainMenu.render).toHaveBeenCalled();
  expect(f.title.textContent).toBe('Wobble Beach');
  expect(f.show).not.toHaveBeenCalled();
  expect(f.target()).toBeNull();
});

it('marks the online pause card and measures the corner note so the card can end above it (#1204)', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = 'online'; app.session.online.phase = 'paused-local';
  const router = new ScreenRouter();
  for (const id of ['m-settings', 'm-pause'] as const) router.register({ id, group: 'menu' }, { hidden: id !== 'm-pause' });
  const toggle = vi.fn(), setProperty = vi.fn();
  const settings = { el: {} as HTMLElement, def: { id: 'm-settings' as const, group: 'menu' as const }, render() {},
    target: () => null, clear() {}, openTab() {}, retarget() {}, show() {} };
  const screen = { el: {} as HTMLElement, def: { id: 'm-sub' as const, group: 'menu' as const }, render: vi.fn() };
  const ui = createSettingsUi({ app, router, home: { title() {} }, settings,
    menu: { openMenu() {}, closeMenu() {}, showContainer() {}, menuOpen: () => true },
    menuEl: { id: 'menu', parentElement: null, classList: { contains: () => false }, closest() { return this; } } as unknown as HTMLElement, menuButton: {} as HTMLElement, mainMenu: screen, onlineStatus: { open: vi.fn() }, screens: new Map(),
    tournament: { ...screen, host: { hidden: true }, show() {} },
    onlinePause: { ...screen, el: { getBoundingClientRect: () => ({ height: 53.2 }) } as unknown as HTMLElement },
    controls: { update() {} }, pauseGame() {}, releaseInputs() {},
    doc: { getElementById: () => ({ textContent: '' }), body: { classList: { toggle }, style: { setProperty } } } as unknown as Document,
  });
  vi.stubGlobal('getComputedStyle', () => ({ zoom: '1.5' }));
  ui.update();
  vi.unstubAllGlobals();
  expect(toggle).toHaveBeenCalledWith('settings-online-pause', false);   // the note keeps its corner: a toast may hold the top
  expect(toggle).toHaveBeenLastCalledWith('pause-online-note', true);
  expect(setProperty).toHaveBeenCalledWith('--settings-pause-height', '36px');   // 53.2 window px inside a menu zoomed by 1.5 (#2584)
  app.session.online.phase = 'playing';
  ui.update();
  expect(toggle).toHaveBeenLastCalledWith('pause-online-note', false);
});

it('Settings yields to the search in progress: the board opens as `resume`, so the search keeps its origin (#1666)', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.profile = {} as NonNullable<typeof app.session.profile>; app.session.match.phase = 'menu';
  (app.session.online.conn as { phase: string }).phase = 'waiting';
  const router = new ScreenRouter();
  const hosts = Object.fromEntries(['m-settings', 'm-step1'].map(id => [id, { hidden: id !== 'm-settings' }]));
  for (const [id, host] of Object.entries(hosts)) router.register({ id: id as ScreenId, group: 'menu' }, host);
  let token: SettingsReturnTarget | null = { kind: 'screen', screen: 'm-step1', profileIdentity: {} };
  const settings = { el: {} as HTMLElement, def: { id: 'm-settings' as const, group: 'menu' as const }, render() {},
    target: () => token, clear: () => { token = null; }, openTab() {}, retarget: (v: SettingsReturnTarget) => { token = v; }, show() {} };
  const screen = { el: {} as HTMLElement, def: { id: 'm-sub' as const, group: 'menu' as const }, render: vi.fn() };
  const open = vi.fn();
  const ui = createSettingsUi({ app, router, home: { title() {} }, settings,
    menu: { openMenu() {}, closeMenu() {}, showContainer() {}, menuOpen: () => true },
    menuEl: { classList: { contains: () => false } } as unknown as HTMLElement, menuButton: {} as HTMLElement, mainMenu: screen, onlineStatus: { open }, screens: new Map(),
    tournament: { ...screen, host: { hidden: true }, show() {} }, onlinePause: screen,
    controls: { update() {} }, pauseGame() {}, releaseInputs() {},
    doc: { getElementById: () => ({ textContent: '' }) } as unknown as Document,
  });
  ui.syncLifecycle();
  expect(token).toBeNull();
  expect(open).toHaveBeenCalledExactlyOnceWith('resume');
});

// #2951: the card is fetched after the start. A tap before that must not pause, hide or move anything until it is there.
it('changes nothing before the Settings card is there, then opens it from the same place', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.match.phase = 'tourney';
  const router = new ScreenRouter();
  const tour = { hidden: false };
  router.register({ id: 'tour', group: 'overlay' }, tour);
  const show = vi.fn(), waiting: (() => void)[] = [];
  const screen = { el: {} as HTMLElement, def: { id: 'm-step1' as const, group: 'menu' as const }, render: vi.fn() };
  const ui = createSettingsUi({ app, router, home: { title() {} },
    settings: { ...screen, target: () => null, clear() {}, openTab() {}, retarget() {}, show }, whenSettings: then => { waiting.push(then); },
    menu: { openMenu() {}, closeMenu() {}, showContainer() {}, menuOpen: () => true },
    menuEl: { classList: { contains: () => true } } as unknown as HTMLElement, menuButton: {} as HTMLElement, mainMenu: screen, onlineStatus: { open: vi.fn() }, screens: new Map(),
    tournament: { ...screen, host: tour, show() {} }, onlinePause: screen,
    controls: { update() {} }, pauseGame() {}, releaseInputs() {},
    doc: { getElementById: () => null, body: { classList: { toggle() {} }, style: { setProperty() {}, removeProperty() {} } } } as unknown as Document,
  });
  ui.showSettings();
  expect([tour.hidden, show.mock.calls.length]).toEqual([false, 0]);
  waiting[0]();
  expect(tour.hidden).toBe(true);
  expect(show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'tournament' }));
});
