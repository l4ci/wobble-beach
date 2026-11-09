import { describe, expect, it } from 'vitest';
import { backStep, chipOwner } from '../../../src/ui/menu-nav';
import type { ScreenId } from '../../../src/config/screens';

describe('backStep: Esc = eine Ebene zurück (#162 AC-2)', () => {
  const clicks: [ScreenId, string][] = [
    ['m-step2', 'm-back'], ['m-sub', 'm-sub-back'], ['m-online', 'ol-back'], ['m-online-status', 'os-back'], ['m-settings', 'm-settings-back'], ['m-profile', 'pf-back'],
    ['m-credits', 'm-credits-back'], ['m-inventory', 'inv-back'], ['m-shop', 'shop-back'], ['m-tour', 't-back'],
  ];
  for (const [screen, btn] of clicks) it(`${screen} klickt ${btn}`, () => expect(backStep(screen, false)).toEqual({ click: btn }));
  it('Pause setzt das Spiel fort', () => expect(backStep('m-pause', false)).toBe('resume'));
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
