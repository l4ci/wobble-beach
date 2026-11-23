import { afterEach, describe, expect, it, vi } from 'vitest';
import { backStep, chipOwner, createOutsideTap, menuBack, outsideTapStep } from '../../../src/ui/menu-nav';
import { ScreenRouter } from '../../../src/ui/router';
import type { ScreenId } from '../../../src/config/screens';

describe('backStep: Esc = eine Ebene zurück (#162 AC-2)', () => {
  const clicks: [ScreenId, string][] = [
    ['m-step2', 'm-back'], ['m-sub', 'm-sub-back'], ['m-online', 'ol-back'], ['m-online-status', 'os-back'], ['m-settings', 'm-settings-back'], ['m-profile', 'pf-back'],
    ['m-credits', 'm-credits-back'], ['m-inventory', 'inv-back'], ['m-shop', 'shop-back'], ['m-tour', 't-back'],
  ];
  for (const [screen, btn] of clicks) it(`${screen} klickt ${btn}`, () => expect(backStep(screen, false)).toEqual({ click: btn }));
  it('Pause: Esc klickt das X des Boards, das fortsetzt (#1204)', () => expect(backStep('m-pause', false)).toEqual({ click: 'p-close' }));
  it('Turnier-Overlay: nur nach dem Turnier (stage done) bricht Esc ab', () => {
    expect(backStep('tour', true)).toEqual({ click: 't-abort' });
    expect(backStep('tour', false)).toBeNull();
  });
  it('Hauptmenü, Onboarding und keine Ansicht: nichts', () => {
    for (const id of (['m-step1', 'm-onboard', null] as const)) expect(backStep(id, true)).toBeNull();
  });
});

describe('chipOwner: welche Ansicht zeichnet nach einem Chip-Klick neu', () => {
  const within = (sel: string) => ({ closest: (s: string) => (s === sel ? {} : null) });
  it('ordnet Container ihrer Ansicht zu', () => {
    expect(chipOwner(within('#tour'))).toBe('tour');
    expect(chipOwner(within('#m-onboard'))).toBe('onboarding');
    expect(chipOwner(within('#m-profile'))).toBe('profile');
    expect(chipOwner(within('#m-tour'))).toBe('tournamentSetup');
    expect(chipOwner(within('#m-settings'))).toBe('settings');
    expect(chipOwner(within('#m-online'))).toBe('onlineLobby');
  });
  it('alles andere ist die Spielvorbereitung', () => expect(chipOwner({ closest: () => null })).toBe('matchSetup'));
  it('#tour hat Vorrang', () => expect(chipOwner({ closest: () => ({}) })).toBe('tour'));
});

describe('outsideTapStep: Tipp auf das Overlay = X der Ansicht (#1142)', () => {
  it('führt den Schritt des X aus', () => {
    expect(outsideTapStep('m-news', false)).toEqual({ click: 'm-news-back' });
    expect(outsideTapStep('m-settings', false)).toEqual({ click: 'm-settings-back' });
    expect(outsideTapStep('m-profile', false)).toEqual({ click: 'pf-back' });
  });
  it('Onboarding, Hauptmenü, laufendes Turnier und keine Ansicht: nichts', () => {
    for (const id of (['m-onboard', 'm-step1', null] as const)) expect(outsideTapStep(id, true)).toBeNull();
    expect(outsideTapStep('tour', false)).toBeNull();
  });
  it('Neuigkeiten (#1127), Umkleide (eigene Logik) und Pause (Hintergrund fängt den Tipp) schließen hier nicht', () => {
    for (const id of (['m-inventory', 'm-pause'] as const)) expect(outsideTapStep(id, false)).toBeNull();
  });
});

describe('createOutsideTap: nur ein Tipp, der außerhalb beginnt und endet (#1142)', () => {
  const overlay = {}, board = {};
  const tap = () => createOutsideTap(t => t === overlay);
  it('Druck und Klick auf dem Overlay schließen', () => { const g = tap(); g.down(overlay); expect(g.click(overlay)).toBe(true); });
  it('ein Zug vom Panel nach außen schließt nicht', () => { const g = tap(); g.down(board); expect(g.click(overlay)).toBe(false); });
  it('ein Klick ohne Druck (Tastatur, Screenreader) schließt nicht', () => expect(tap().click(overlay)).toBe(false));
  it('ein Klick auf dem Panel schließt nicht', () => { const g = tap(); g.down(overlay); expect(g.click(board)).toBe(false); });
  it('der Druck gilt nur für einen Klick', () => { const g = tap(); g.down(overlay); g.click(overlay); expect(g.click(overlay)).toBe(false); });
  it('cancel verwirft den Druck', () => { const g = tap(); g.down(overlay); g.cancel(); expect(g.click(overlay)).toBe(false); });
});

describe('menuBack with a modal dialog', () => {
  const setup = (dialog: boolean) => {
    const back = { click: vi.fn() }, close = vi.fn();
    const view = { querySelector: (sel: string) => dialog && sel.includes('aria-modal') ? { dispatchEvent: (e: Event) => { close(e.type); return true; } } : null };
    vi.stubGlobal('document', { getElementById: (id: string) => id === 'm-sub' ? view : id === 'm-sub-back' ? back : null });
    const router = new ScreenRouter(); router.register({ id: 'm-sub', group: 'menu' }, { hidden: false });
    return { back, close, router };
  };
  afterEach(() => vi.unstubAllGlobals());
  it('closes the dialog and does not leave the screen', () => {
    const t = setup(true);
    menuBack({ router: t.router, tourDone: () => false });
    expect(t.close).toHaveBeenCalledWith('dialog-close');
    expect(t.back.click).not.toHaveBeenCalled();
  });
  it('without a dialog clicks the back button as before', () => {
    const t = setup(false);
    menuBack({ router: t.router, tourDone: () => false });
    expect(t.close).not.toHaveBeenCalled();
    expect(t.back.click).toHaveBeenCalledTimes(1);
  });
});
