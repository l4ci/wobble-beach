import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODE_SELECT_DEF } from '../../../src/ui/screens/mode-select';
import { onlineCardModel } from '../../../src/ui/components/online-card';
import { t as t$ } from '../../../src/i18n';
import type { OnlineView } from '../../../src/config/online-view';
import { playScreen as setup, SIGNED_IN, SIGNED_OUT } from './play-screen-dom';
import type { AccountView } from '../../../src/ui/contracts/account';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const ON = { shown: true, disabled: false }, OFF = { shown: false, disabled: false };
const view = (account: typeof SIGNED_IN) => account as AccountView | null;

describe('online card model', () => {
  it('signed in: Quick-Match, Ranked, Freund einladen and the leaderboard link, all enabled', () => {
    expect(onlineCardModel({} as OnlineView, view(SIGNED_IN), 'ok')).toEqual({ state: 'default', quick: ON, ranked: ON, friend: ON, leaderboard: ON });
  });
  it('signed out with accounts on: Ranked stays visible and turns into sign-in; Quick-Match stays open to guests', () => {
    expect(onlineCardModel({} as OnlineView, view(SIGNED_OUT), 'ok')).toEqual({ state: 'signed-out', quick: ON, ranked: ON, friend: ON, leaderboard: ON });
  });
  it.each([['no account service', null], ['accounts disabled', { enabled: false, session: null }]] as const)('accounts off (%s): no Ranked and no leaderboard link', (_name, account) => {
    expect(onlineCardModel({} as OnlineView, view(account), 'ok')).toEqual({ state: 'accounts-off', quick: ON, ranked: OFF, friend: ON, leaderboard: OFF });
  });
});

describe('online card: Ranked, leaderboard and lobby (#1426)', () => {
  it('signed in: Ranked starts the ranked search from the play screen', () => {
    const t = setup(SIGNED_IN);
    expect(t.$('oc-ranked').textContent).toBe(t$('menu.online.ranked'));
    t.$('oc-ranked').click();
    expect(t.ranked).toHaveBeenCalledTimes(1);
    expect(t.openFrom).toHaveBeenCalledWith('play');
    expect(t.router.visible()).toBe('m-online-status');
  });
  it('signed out: Ranked reads "Für Ranked anmelden" and opens sign-in, never the ranked search', () => {
    const t = setup(SIGNED_OUT);
    expect(t.$('oc-ranked').hidden).toBe(false);
    expect(t.$('oc-ranked').textContent).toBe(t$('menu.online.rankedSignIn'));
    t.$('oc-ranked').click();
    expect(t.signIn).toHaveBeenCalledTimes(1);
    expect(t.ranked).not.toHaveBeenCalled();
    expect(t.router.visible()).toBe('m-sub');
  });
  it.each([['no account service', null], ['accounts disabled', { enabled: false, session: null }]] as const)('accounts off (%s): Ranked and the leaderboard link are not rendered, Quick-Match is', (_name, account) => {
    const t = setup(account);
    expect(t.$('oc-ranked').hidden).toBe(true);
    expect(t.$('oc-leaderboard').hidden).toBe(true);
    expect(t.$('oc-quick').hidden).toBe(false);
  });
  it('Back from the lobby opened by Freund einladen lands on #oc-friend', () => {
    const t = setup(SIGNED_IN);
    t.$('oc-friend').click();
    t.popTo('m-sub');
    expect(t.doc.activeElement?.id, "expected '#oc-friend' to be the active element").toBe('oc-friend');
  });
});

describe('online card: Quick-Match and cancel (#1426)', () => {
  it('starts the search from the card and records the play screen as its origin', () => {
    const t = setup();
    t.$('oc-quick').click();
    expect(t.quick).toHaveBeenCalledTimes(1);
    expect(t.openFrom).toHaveBeenCalledWith('play');
    expect(t.router.visible()).toBe('m-online-status');
    expect(t.statusRender).toHaveBeenCalled();
  });

  it('Enter on Cancel returns to m-sub with the focus on #oc-quick, after the delayed Enter refocus', () => {
    vi.useFakeTimers();
    const t = setup();
    t.keyboard.noteInput('other');
    t.$('oc-quick').click();
    t.$('os-back').focus();
    t.enter();           // keyboard-nav schedules its 30 ms refocus; the native click pops the history entry
    t.popTo('m-sub');
    vi.advanceTimersByTime(30);
    expect(t.doc.activeElement?.id, "expected '#oc-quick' to be the active element").toBe('oc-quick');
  });

  it('a touch cancel also lands on #oc-quick; the target is one-shot and the next return falls back to the first tile', () => {
    vi.useFakeTimers();
    const t = setup();
    t.$('oc-quick').click();
    t.popTo('m-sub');
    expect(t.doc.activeElement?.id, "expected '#oc-quick' to be the active element").toBe('oc-quick');
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.id).toBe('oc-quick');
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.dataset.mode).toBe('bot');
  });

  it('a later click on the play screen replaces a pending return target', () => {
    const t = setup();
    t.modes.returnFocus('oc-quick');
    t.modes.el.click();
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.dataset.mode).toBe('bot');
    t.modes.returnFocus('oc-quick');
    t.$('oc-friend').click();
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.id).toBe('oc-friend');
  });
});
