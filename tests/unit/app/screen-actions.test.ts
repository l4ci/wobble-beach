import { describe, expect, it, vi } from 'vitest';
import { createScreenNav, createSetPurist, createTiltDenied, releasePointerLock } from '../../../src/app/screen-actions';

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
