import { afterEach, describe, expect, it, vi } from 'vitest';
import { backStep, chipOwner, createOutsideTap, menuBack, outsideTapStep } from '../../../src/ui/menu-nav';
import { ScreenRouter } from '../../../src/ui/router';
import type { ScreenId } from '../../../src/config/screens';

describe('backStep: Esc = one level back (#162 AC-2)', () => {
  const clicks: [ScreenId, string][] = [
    ['m-step2', 'm-back'], ['m-sub', 'm-sub-back'], ['m-online', 'ol-back'], ['m-online-status', 'os-back'], ['m-settings', 'm-settings-back'], ['m-profile', 'pf-back'],
    ['m-credits', 'm-credits-back'], ['m-inventory', 'inv-back'], ['m-shop', 'shop-back'], ['m-tour', 't-back'],
  ];
  for (const [screen, btn] of clicks) it(`${screen} clicks ${btn}`, () => expect(backStep(screen, false)).toEqual({ click: btn }));
  it('pause: Esc clicks the board X, which resumes (#1204)', () => expect(backStep('m-pause', false)).toEqual({ click: 'p-close' }));
  it('tournament overlay: Esc aborts only after the tournament (stage done)', () => {
    expect(backStep('tour', true)).toEqual({ click: 't-abort' });
    expect(backStep('tour', false)).toBeNull();
  });
  it('main menu, onboarding and no view: nothing', () => {
    for (const id of (['m-step1', 'm-onboard', null] as const)) expect(backStep(id, true)).toBeNull();
  });
});

describe('chipOwner: which view redraws after a chip click', () => {
  const within = (sel: string) => ({ closest: (s: string) => (s === sel ? {} : null) });
  it('maps containers to their view', () => {
    expect(chipOwner(within('#tour'))).toBe('tour');
    expect(chipOwner(within('#m-onboard'))).toBe('onboarding');
    expect(chipOwner(within('#m-profile'))).toBe('profile');
    expect(chipOwner(within('#m-tour'))).toBe('tournamentSetup');
    expect(chipOwner(within('#m-settings'))).toBe('settings');
    expect(chipOwner(within('#m-online'))).toBe('onlineLobby');
  });
  it('everything else is the match setup', () => expect(chipOwner({ closest: () => null })).toBe('matchSetup'));
  it('#tour takes precedence', () => expect(chipOwner({ closest: () => ({}) })).toBe('tour'));
});

describe('outsideTapStep: tap on the overlay = the view X (#1142)', () => {
  it('runs the X step', () => {
    expect(outsideTapStep('m-news', false)).toEqual({ click: 'm-news-back' });
    expect(outsideTapStep('m-settings', false)).toEqual({ click: 'm-settings-back' });
    expect(outsideTapStep('m-profile', false)).toEqual({ click: 'pf-back' });
  });
  it('onboarding, main menu, running tournament and no view: nothing', () => {
    for (const id of (['m-onboard', 'm-step1', null] as const)) expect(outsideTapStep(id, true)).toBeNull();
    expect(outsideTapStep('tour', false)).toBeNull();
  });
  it('news (#1127), wardrobe (own logic) and pause (backdrop catches the tap) do not close here', () => {
    for (const id of (['m-inventory', 'm-pause'] as const)) expect(outsideTapStep(id, false)).toBeNull();
  });
});

describe('createOutsideTap: only a tap that starts and ends outside (#1142)', () => {
  const overlay = {}, board = {};
  const tap = () => createOutsideTap(t => t === overlay);
  it('press and click on the overlay close', () => { const g = tap(); g.down(overlay); expect(g.click(overlay)).toBe(true); });
  it('a drag from the panel to the outside does not close', () => { const g = tap(); g.down(board); expect(g.click(overlay)).toBe(false); });
  it('a click without a press (keyboard, screen reader) does not close', () => expect(tap().click(overlay)).toBe(false));
  it('a click on the panel does not close', () => { const g = tap(); g.down(overlay); expect(g.click(board)).toBe(false); });
  it('the press counts for one click only', () => { const g = tap(); g.down(overlay); g.click(overlay); expect(g.click(overlay)).toBe(false); });
  it('cancel discards the press', () => { const g = tap(); g.down(overlay); g.cancel(); expect(g.click(overlay)).toBe(false); });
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

describe('menuBack on a screen whose Back depends on its inner view (#2306)', () => {
  const setup = (resolved: boolean) => {
    const back = { click: vi.fn() };
    const card = { querySelector: () => null };
    vi.stubGlobal('document', { getElementById: (id: string) => id === 'm-onboard' ? card : null });
    const resolve = vi.fn((root: unknown) => resolved && root === card ? back as unknown as HTMLElement : null);
    const router = new ScreenRouter(); router.register({ id: 'm-onboard', group: 'menu', back: resolve }, { hidden: false });
    return { back, resolve, router };
  };
  afterEach(() => vi.unstubAllGlobals());
  it('clicks the Back the screen resolves for its visible view', () => {
    const t = setup(true);
    menuBack({ router: t.router, tourDone: () => false });
    expect(t.resolve).toHaveBeenCalledTimes(1);
    expect(t.back.click).toHaveBeenCalledTimes(1);
  });
  it('does nothing when the visible view has no Back (the onboarding start)', () => {
    const t = setup(false);
    menuBack({ router: t.router, tourDone: () => false });
    expect(t.resolve).toHaveBeenCalledTimes(1);
    expect(t.back.click).not.toHaveBeenCalled();
  });
});
