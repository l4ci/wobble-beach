import { describe, expect, it, vi } from 'vitest';
import type { GameMode } from '../../../src/config/rules';
import { createInputActions, createShowTournamentUi, createRerenderVisible, createResizeHandler, createTiltPermissionHandler, createScreenNav, createSetPurist, createTiltDenied, releasePointerLock } from '../../../src/app/screen-actions';
import { SCREEN_IDS } from '../../../src/config/screens';

describe('createScreenNav (Puristen-Modus sperrt Shop und Inventar)', () => {
  const mk = (shop: boolean, inventory: boolean) => {
    const log: string[] = [];
    const nav = createScreenNav({
      router: { show: id => log.push(`show:${id}`) }, mainMenu: { render: () => log.push('render') },
      shop: { open: () => log.push('shop') }, inventory: { show: () => log.push('inv') },
      features: () => ({ shop, inventory }), setMenuTitle: t => log.push(`title:${t}`),
    });
    return { nav, log };
  };
  it('öffnet Shop und Inventar, wenn freigeschaltet', () => {
    const { nav, log } = mk(true, true);
    nav.openShop(); nav.openInventory();
    expect(log).toEqual(['shop', 'inv']);
  });
  it('führt bei gesperrtem Feature ins Hauptmenü', () => {
    const { nav, log } = mk(false, false);
    nav.openShop();
    expect(log).toEqual(['show:m-step1', 'render', 'title:Wobble Beach']);
    log.length = 0; nav.openInventory();
    expect(log).toEqual(['show:m-step1', 'render', 'title:Wobble Beach']);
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
  it('im Menü: Menü-Skins', () => {
    const { set, log, session } = mk(true);
    set(true);
    expect(session.purist).toBe(true);
    expect(log).toEqual(['save', 'menuSkins', 'button', 'render']);
  });
  it('im Match: Seiten-Skins', () => {
    const { set, log } = mk(false);
    set(true);
    expect(log).toEqual(['save', 'skins', 'button', 'render']);
  });
});

describe('createTiltDenied', () => {
  it('stellt alle Neigungs-Auswahlen auf Touch und meldet es', () => {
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
  it('lässt ein Profil ohne Neigung unberührt', () => {
    const setProfileDevice = vi.fn();
    createTiltDenied({ uiState: { tiltDenied: false }, devs: [], tourPlayers: () => [], profile: () => null, setProfileDevice, demoteOnboardingTilt() {}, refreshHelp() {}, rerenderVisible() {}, toast() {} })();
    expect(setProfileDevice).not.toHaveBeenCalled();
  });
});

describe('releasePointerLock', () => {
  it('gibt den Zeiger nur frei, wenn er gesperrt ist, und schluckt Fehler', () => {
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
  it('Escape im Menü geht eine Ebene zurück', () => { const { a, log } = mk(true, 'bot', 'over'); a.escape(); expect(log).toEqual(['back', 'refocus']); });
  it('Escape nach Spielende führt ins Hauptmenü, im Turnier pausiert es', () => {
    const r = mk(false, 'bot', 'over'); r.a.escape(); expect(r.log).toEqual(['main']);
    const t = mk(false, 'tournament', 'over'); t.a.escape(); expect(t.log).toEqual(['pause']);
  });
  it('autoPause pausiert nicht bei offenem Menü', () => {
    const { a, log } = mk(true, 'bot', 'rally'); a.autoPause(); expect(log).toEqual([]);
  });
});

describe('Verdrahtungs-Helfer', () => {
  it('showTournamentUi: Menü zu, Knopf weg, Zeiger frei, Overlay', () => {
    const log: string[] = [];
    createShowTournamentUi({ closeMenu: () => log.push('close'), hideMenuButton: () => log.push('hide'), releasePointerLock: () => log.push('release'), showOverlay: () => log.push('show') })();
    expect(log).toEqual(['close', 'hide', 'release', 'show']);
  });
  it('rerenderVisible zeichnet nur sichtbare Ansichten mit dem Registry-Flag', () => {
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
  it('resize richtet die Umkleide nur bei offenem Inventar neu aus', () => {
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
  it('tiltPermission reagiert nur auf denied', () => {
    const f = vi.fn(), h = createTiltPermissionHandler(f);
    h('needed'); h('granted'); expect(f).not.toHaveBeenCalled();
    h('denied'); expect(f).toHaveBeenCalledOnce();
  });
});
