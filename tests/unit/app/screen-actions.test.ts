import { describe, expect, it, vi } from 'vitest';
import type { GameMode } from '../../../src/config/rules';
import { createInputActions, createShowTournamentUi, createRerenderVisible, createResizeHandler, createTiltPermissionHandler, createScreenNav, createSetPurist, createTiltDenied, releasePointerLock } from '../../../src/app/screen-actions';
import { SCREEN_IDS } from '../../../src/config/screens';

describe('createScreenNav (purist mode locks wardrobe)', () => {
  const mk = (inventory: boolean) => {
    const log: string[] = [];
    const nav = createScreenNav({
      home: { to: id => log.push(`home:${id}`) },
      inventory: { show: () => log.push('inv') },
      features: () => ({ inventory }),
    });
    return { nav, log };
  };
  it('opens inventory when unlocked', () => {
    const { nav, log } = mk(true);
    nav.openInventory();
    expect(log).toEqual(['inv']);
  });
  it('leads to the main menu when the feature is locked', () => {
    const { nav, log } = mk(false);
    nav.openInventory();
    expect(log).toEqual(['home:m-step1']);
  });
});

describe('createSetPurist', () => {
  const mk = (menuPhase: boolean) => {
    const log: string[] = [], session = { purist: false, profile: null };
    const set = createSetPurist({
      session, menuPhase: () => menuPhase, saveSettings: () => log.push('save'),
      assignMenuSkins: () => log.push('menuSkins'), assignSkins: () => log.push('skins'),
      refreshProfileButton: () => log.push('button'), renderMainMenu: () => log.push('render'),
    });
    return { set, log, session };
  };
  it('in the menu: menu skins', () => {
    const { set, log, session } = mk(true);
    set(true);
    expect(session.purist).toBe(true);
    expect(log).toEqual(['save', 'menuSkins', 'button', 'render']);
  });
  it('in a match: side skins', () => {
    const { set, log } = mk(false);
    set(true);
    expect(log).toEqual(['save', 'skins', 'button', 'render']);
  });
});

describe('createTiltDenied', () => {
  it('switches every tilt choice to touch and reports it', () => {
    const uiState = { tiltDenied: false }, devs = ['tilt', 'keys'], players = [{ device: 'tilt' }, { device: 'gamepad' }];
    const profile = { device: 'tilt' }, setProfileDevice = vi.fn(), toast = vi.fn(), demote = vi.fn(), help = vi.fn(), rerender = vi.fn();
    createTiltDenied({ uiState, devs, tourPlayers: () => players, profile: () => profile, setProfileDevice, demoteOnboardingTilt: demote, refreshHelp: help, rerenderVisible: rerender, toast })();
    expect(uiState.tiltDenied).toBe(true);
    expect(devs).toEqual(['touch', 'keys']);
    expect(players.map(p => p.device)).toEqual(['touch', 'gamepad']);
    expect(setProfileDevice).toHaveBeenCalledWith('touch');
    expect([demote, help, rerender].every(f => f.mock.calls.length === 1)).toBe(true);
    expect(toast).toHaveBeenCalledWith('Neigung nicht erlaubt – es gilt Touch');
  });
  it('leaves a profile without tilt untouched', () => {
    const setProfileDevice = vi.fn();
    createTiltDenied({ uiState: { tiltDenied: false }, devs: [], tourPlayers: () => [], profile: () => null, setProfileDevice, demoteOnboardingTilt() {}, refreshHelp() {}, rerenderVisible() {}, toast() {} })();
    expect(setProfileDevice).not.toHaveBeenCalled();
  });
});

describe('releasePointerLock', () => {
  it('releases the pointer only when it is locked, and swallows errors', () => {
    const exit = vi.fn();
    releasePointerLock({ pointerLockElement: null, exitPointerLock: exit });
    expect(exit).not.toHaveBeenCalled();
    releasePointerLock({ pointerLockElement: {} as Element, exitPointerLock: exit });
    expect(exit).toHaveBeenCalledOnce();
    expect(() => releasePointerLock({ pointerLockElement: {} as Element, exitPointerLock: () => { throw new Error('x'); } })).not.toThrow();
  });
});

describe('createInputActions', () => {
  const mk = (menuOpen: boolean, mode: GameMode, phase: string) => {
    const log: string[] = [];
    const a = createInputActions({
      menu: { menuOpen: () => menuOpen, menuBack: () => log.push('back'), kbRefocus: () => log.push('refocus') },
      state: () => ({ mode, phase }), toMainMenu: () => log.push('main'), pauseGame: () => log.push('pause'),
    });
    return { a, log };
  };
  it('Escape in the menu goes back one level', () => { const { a, log } = mk(true, 'bot', 'over'); a.escape(); expect(log).toEqual(['back', 'refocus']); });
  it('Escape after game over leads to the main menu; in a tournament it pauses', () => {
    const r = mk(false, 'bot', 'over'); r.a.escape(); expect(r.log).toEqual(['main']);
    const t = mk(false, 'tournament', 'over'); t.a.escape(); expect(t.log).toEqual(['pause']);
  });
  it('autoPause does not pause with the menu open', () => {
    const { a, log } = mk(true, 'bot', 'rally'); a.autoPause(); expect(log).toEqual([]);
  });
});

describe('wiring helpers', () => {
  it('showTournamentUi: menu closed, button gone, pointer released, overlay', () => {
    const log: string[] = [];
    createShowTournamentUi({ closeMenu: () => log.push('close'), hideMenuButton: () => log.push('hide'), releasePointerLock: () => log.push('release'), showOverlay: () => log.push('show') })();
    expect(log).toEqual(['close', 'hide', 'release', 'show']);
  });
  it('rerenderVisible redraws only visible views with the registry flag', () => {
    const calls: string[] = [];
    const handles = new Map(SCREEN_IDS.map(id => [id, { render: () => { calls.push(id); } }]));
    const shown = new Set<string>(['m-settings', 'm-step2', 'm-credits', 'm-pause', 'tour']);
    const router = { isVisible: (id: string) => shown.has(id) };
    createRerenderVisible({ flag: 'deviceBound', router, handles })();
    expect(calls).toEqual(['m-step2', 'm-settings', 'tour']);
    calls.length = 0;
    createRerenderVisible({ flag: 'rerender', router, handles })();
    expect(calls).toEqual(['m-settings', 'm-credits', 'tour']);
    calls.length = 0;
    createRerenderVisible({ flag: 'rerender', router: { isVisible: () => false }, handles })();
    expect(calls).toEqual([]);
  });
  it('resize realigns the wardrobe only with the inventory open', () => {
    const resizeCanvas = vi.fn(), reorientWardrobe = vi.fn(), reorientHome = vi.fn();
    createResizeHandler({ resizeCanvas, visibleScreen: () => 'm-inventory', reorientWardrobe, reorientHome })();
    createResizeHandler({ resizeCanvas, visibleScreen: () => null, reorientWardrobe, reorientHome })();
    expect(resizeCanvas).toHaveBeenCalledTimes(2);
    expect(reorientWardrobe).toHaveBeenCalledTimes(1);
    expect(reorientHome).not.toHaveBeenCalled();
  });
  it('resize fits the large home wobble again only while the home screen is open (#1126)', () => {
    const resizeCanvas = vi.fn(), reorientWardrobe = vi.fn(), reorientHome = vi.fn();
    createResizeHandler({ resizeCanvas, visibleScreen: () => 'm-step1', reorientWardrobe, reorientHome })();
    expect(reorientHome).toHaveBeenCalledTimes(1);
    expect(reorientWardrobe).not.toHaveBeenCalled();
  });
  it('resizes home-backed cards and still updates the Settings zoom row; pause cards keep the court', () => {
    const reorientHome = vi.fn(), rerenderZoom = vi.fn();
    const deps = { resizeCanvas() {}, visibleScreen: () => 'm-settings' as const, reorientWardrobe() {}, reorientHome, rerenderZoom };
    createResizeHandler({ ...deps, homeBackdrop: () => true })();
    expect(reorientHome).toHaveBeenCalledOnce();
    expect(rerenderZoom).toHaveBeenCalledWith('m-settings');
    createResizeHandler({ ...deps, homeBackdrop: () => false })();
    expect(reorientHome).toHaveBeenCalledOnce();
    expect(rerenderZoom).toHaveBeenCalledTimes(2);
  });
  it('tiltPermission reacts only to denied', () => {
    const f = vi.fn(), h = createTiltPermissionHandler(f);
    h('needed'); h('granted'); expect(f).not.toHaveBeenCalled();
    h('denied'); expect(f).toHaveBeenCalledOnce();
  });
});


it('opens the wardrobe on New while keeping the usual inventory start unchanged', () => {
  const show = vi.fn();
  const nav = createScreenNav({ home: { to() {} }, inventory: { show }, features: () => ({ inventory: true }) });
  nav.openWardrobe({ tab: 'featured' });
  expect(show).toHaveBeenLastCalledWith({ tab: 'featured' });
  nav.openInventory();
  expect(show).toHaveBeenLastCalledWith();
});
