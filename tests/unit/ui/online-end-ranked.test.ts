import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { OnlineView } from '../../../src/config/online-view';
import type { UiContext } from '../../../src/ui/context';
import { canRankAgain, endModel, mountOnlineEnd } from '../../../src/ui/screens/online-end';

afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });

const view = (over: Partial<OnlineView['conn']> = {}, rest: Partial<OnlineView> = {}): OnlineView => ({
  side: 0, rules: { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'Ann', color: 'Orange', country: 'DE', level: 4 }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }],
  phase: 'ended', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false,
  afk: [{ warning: false, left: 15 }, { warning: false, left: 15 }], connectionAlive: true, message: '',
  conn: { phase: 'idle', role: null, code: '', error: null, pairType: null, rematch: { mine: false }, quick: true, alternatives: false, background: false, acceptLeft: null, ranked: false, searchSince: 0, ...over },
  ...rest,
} as OnlineView);

describe('endModel: Nochmal Ranked (#1425)', () => {
  it('after a ranked match it offers Nochmal Ranked in place of the disabled Rematch', () => {
    expect(endModel('online', view({ ranked: true }), undefined, true)).toMatchObject({ rankedAgain: true, rematchLabel: 'Nochmal Ranked', rematchDisabled: false, newRoom: false });
  });
  it('offers it after a lost link too: the search goes to the server, not to the old opponent', () => {
    expect(endModel('online', view({ ranked: true, error: 'closed' }, { connectionAlive: false }), undefined, true)).toMatchObject({ rankedAgain: true, rematchDisabled: false, newRoom: false });
  });
  it('when a ranked search cannot start the screen stays as before: Rematch disabled, no new room', () => {
    expect(endModel('online', view({ ranked: true }), undefined, false)).toMatchObject({ rankedAgain: false, rematchLabel: 'Rematch', rematchDisabled: true, newRoom: false, note: 'Ranked: keine Revanche möglich.' });
    expect(endModel('online', view({ ranked: true }))).toMatchObject({ rankedAgain: false, rematchDisabled: true });
  });
  it('an unranked match is unchanged: Rematch as today, whether or not ranked could start', () => {
    for (const ready of [true, false]) {
      expect(endModel('online', view(), undefined, ready)).toMatchObject({ rankedAgain: false, rematchLabel: 'Rematch', rematchDisabled: false, newRoom: false });
      expect(endModel('online', view({}, { connectionAlive: false }), undefined, ready)).toMatchObject({ rankedAgain: false, rematchDisabled: true, newRoom: true });
    }
  });
  it('speaks the language of the screen', () => {
    setLang('en');
    expect(endModel('online', view({ ranked: true }), undefined, true).rematchLabel).toBe('Ranked again');
  });
});

describe('canRankAgain', () => {
  const session = { accountId: 'a', isAdmin: false, csrfToken: 'x' };
  const account = (enabled: boolean, ready: boolean, signedIn: boolean) => ({ ready, view: { enabled, session: signedIn ? session : null } });
  it('needs the account service, a settled lookup and a signed-in account', () => {
    expect(canRankAgain(account(true, true, true))).toBe(true);
    expect(canRankAgain(account(true, true, false))).toBe(false);
    expect(canRankAgain(account(true, false, true))).toBe(false);
    expect(canRankAgain(account(false, true, true))).toBe(false);
    expect(canRankAgain(undefined)).toBe(false);
  });
});

describe('mountOnlineEnd: Nochmal Ranked', () => {
  function mount(signedIn: boolean) {
    const listeners: Record<string, Record<string, () => void>> = {};
    const button = (id: string) => ({ hidden: false, disabled: false, textContent: '', addEventListener: (type: string, fn: () => void) => { (listeners[id] ??= {})[type] = fn; } });
    const rematch = button('rematch');
    const nodes: Record<string, unknown> = { '#oe-rematch': rematch, '#oe-leave': button('leave'), '#oe-note': button('note'), '#oe-newroom': button('newroom'), '.awards': { replaceChildren: vi.fn() } };
    const element = { hidden: true, classList: { toggle: vi.fn() }, querySelectorAll: () => [], querySelector: (selector: string) => nodes[selector] };
    vi.stubGlobal('document', { getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
    const calls: string[] = [];
    const note = (name: string) => () => { calls.push(name); };
    const ctx = {
      session: { mode: 'online', lastAwards: [null, null] },
      query: { features: { progression: true }, online: view({ ranked: true }) },
      actions: { exitToMenu: note('exitToMenu'), online: { rematch: note('rematch'), ranked: note('ranked'), leave: note('leave'), host: note('host') } },
      router: { show: (id: string) => { calls.push(`show:${id}`); } },
      screens: { onlineStatus: { render: note('status.render') } },
      account: { ready: true, view: { enabled: true, session: signedIn ? { accountId: 'a', isAdmin: false, csrfToken: 'x' } : null } },
    } as unknown as UiContext;
    const screen = mountOnlineEnd(ctx);
    screen.render();
    return { rematch, click: () => listeners.rematch.click(), calls };
  }
  it('signed in: the button reads Nochmal Ranked and starts a new ranked search, never a rematch', () => {
    const { rematch, click, calls } = mount(true);
    expect(rematch).toMatchObject({ textContent: 'Nochmal Ranked', disabled: false, hidden: false });
    click();
    expect(calls).toEqual(['leave', 'exitToMenu', 'ranked', 'show:m-online-status', 'status.render']);
  });
  it('signed out: the disabled Rematch of today, and a click does nothing', () => {
    const { rematch, click, calls } = mount(false);
    expect(rematch).toMatchObject({ textContent: 'Rematch', disabled: true });
    click();
    expect(calls).toEqual([]);
  });
});
