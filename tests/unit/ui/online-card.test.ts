import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODE_SELECT_DEF } from '../../../src/ui/screens/mode-select';
import { onlineCardModel, rankedStart } from '../../../src/ui/components/online-card';
import { t as t$ } from '../../../src/i18n';
import type { OnlineReach, OnlineView } from '../../../src/config/online-view';
import { playScreen, SIGNED_IN, SIGNED_OUT, type PlayAccount, type PlayOptions } from './play-screen-dom';
import type { AccountUi } from '../../../src/ui/contracts/account';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** The panel on its Online tab. */
const setup = (account?: PlayAccount, opts: PlayOptions = {}) => playScreen(account, { last: 'quick', ...opts });
const ON = { shown: true, disabled: false }, OFF = { shown: false, disabled: false }, DIMMED = { shown: true, disabled: true };
/** The account port as the card reads it; `ready: false` = the initial lookup has not settled. */
const acct = (account: PlayAccount, ready = true) => (account ? { ready, view: account } : null) as AccountUi | null;
const online = (reach: OnlineReach = 'ok', phase = 'idle') => ({ reach, conn: { phase } }) as OnlineView;

describe('rankedStart: the one rule for whether a ranked search can start (card and end screen)', () => {
  it('accounts off: hidden; lookup unsettled: wait; nobody signed in: sign-in; offline or unreachable: blocked; else search', () => {
    expect(rankedStart('ok', acct(null))).toBe('hidden');
    expect(rankedStart('ok', acct({ enabled: false, session: null }))).toBe('hidden');
    expect(rankedStart('ok', acct(SIGNED_IN, false))).toBe('wait');
    expect(rankedStart('ok', acct(SIGNED_OUT))).toBe('sign-in');
    expect(rankedStart('unreachable', acct(SIGNED_OUT))).toBe('sign-in');
    expect(rankedStart('unreachable', acct(SIGNED_IN))).toBe('blocked');
    expect(rankedStart('offline', acct(SIGNED_IN))).toBe('blocked');
    expect(rankedStart('ok', acct(SIGNED_IN))).toBe('search');
  });
});

describe('online card model', () => {
  it('signed in: Quick-Match, Ranked and Freund einladen, all enabled', () => {
    expect(onlineCardModel(online(), acct(SIGNED_IN))).toEqual({ state: 'default', signIn: false, quick: ON, ranked: ON, friend: ON, team: ON, cup: ON, rank: null, retry: OFF });
  });
  it('signed out with accounts on: Ranked stays visible and turns into sign-in; Quick-Match stays open to guests', () => {
    expect(onlineCardModel(online(), acct(SIGNED_OUT))).toEqual({ state: 'signed-out', signIn: true, quick: ON, ranked: ON, friend: ON, team: ON, cup: ON, rank: null, retry: OFF });
  });
  it.each([['no account service', null], ['accounts disabled', { enabled: false, session: null }]] as const)('accounts off (%s): no Ranked', (_name, account) => {
    expect(onlineCardModel(online(), acct(account))).toEqual({ state: 'accounts-off', signIn: false, quick: ON, ranked: OFF, friend: ON, team: ON, cup: ON, rank: null, retry: OFF });
  });
  it('account lookup not settled: Ranked waits, disabled, until it is known whether to search or to ask for sign-in', () => {
    expect(onlineCardModel(online(), acct(SIGNED_OUT, false))).toEqual({ state: 'default', signIn: false, quick: ON, ranked: DIMMED, friend: ON, team: ON, cup: ON, rank: null, retry: OFF });
    expect(onlineCardModel(online(), acct(SIGNED_IN, false))).toMatchObject({ ranked: DIMMED });
  });
  it.each(['offline', 'unreachable'] as const)('%s: Quick-Match, Ranked and Freund einladen are disabled, Retry shows', reach => {
    expect(onlineCardModel(online(reach), acct(SIGNED_IN))).toEqual({ state: reach, signIn: false, quick: DIMMED, ranked: DIMMED, friend: DIMMED, team: DIMMED, cup: DIMMED, rank: null, retry: ON });
  });
  it('unreachable with accounts off: Ranked stays hidden', () => {
    expect(onlineCardModel(online('unreachable'), acct(null))).toEqual({ state: 'unreachable', signIn: false, quick: DIMMED, ranked: OFF, friend: DIMMED, team: DIMMED, cup: DIMMED, rank: null, retry: ON });
  });
  it.each(['waiting', 'connecting', 'found'])('a running search (%s) disables the three buttons: no second search', phase => {
    expect(onlineCardModel(online('ok', phase), acct(SIGNED_IN))).toEqual({ state: 'search-running', signIn: false, quick: DIMMED, ranked: DIMMED, friend: DIMMED, team: DIMMED, cup: DIMMED, rank: null, retry: OFF });
  });
  it('a failed search is over: the card is open again', () => {
    expect(onlineCardModel(online('ok', 'failed'), acct(SIGNED_IN)).state).toBe('default');
  });
});

describe('online card: server unreachable (#1426 T3)', () => {
  it('unreachable: the three buttons are disabled and do nothing; the status line and Retry show', () => {
    const t = setup(SIGNED_IN, { reach: 'unreachable' });
    for (const id of ['oc-quick', 'oc-ranked', 'oc-friend', 'oc-team', 'oc-cup']) expect(t.$(id).disabled, `#${id} disabled`).toBe(true);
    expect(t.$('oc-status').hidden).toBe(false);
    expect(t.$('oc-status').textContent).toBe(t$('menu.online.unreachable'));
    expect(t.$('oc-retry').hidden).toBe(false);
    t.$('oc-quick').click(); t.$('oc-ranked').click();
    expect(t.quick).not.toHaveBeenCalled();
    expect(t.ranked).not.toHaveBeenCalled();
    expect(t.router.visible()).toBe('m-sub');
  });
  it('offline: the status line names the missing connection', () => {
    const t = setup(SIGNED_IN, { reach: 'offline' });
    expect(t.$('oc-quick').disabled).toBe(true);
    expect(t.$('oc-status').textContent).toBe(t$('menu.online.offline'));
  });
  it('Retry clears the flag, opens the buttons again and focuses Quick-Match', () => {
    const t = setup(SIGNED_IN, { reach: 'unreachable' });
    t.$('oc-retry').focus();
    t.$('oc-retry').click();
    expect(t.retryReach).toHaveBeenCalledTimes(1);
    expect(t.$('oc-quick').disabled).toBe(false);
    expect(t.$('oc-status').hidden).toBe(true);
    expect(t.$('oc-retry').hidden).toBe(true);
    expect(t.doc.activeElement?.id, "expected '#oc-quick' to be the active element").toBe('oc-quick');
  });
  it('reachable: no status line and no Retry', () => {
    const t = setup(SIGNED_IN);
    expect(t.$('oc-status').hidden).toBe(true);
    expect(t.$('oc-retry').hidden).toBe(true);
  });
  it('a running search disables the card buttons', () => {
    const t = setup(SIGNED_IN, { connPhase: 'waiting' });
    expect(t.$('oc-quick').disabled).toBe(true);
    t.$('oc-quick').click();
    expect(t.quick).not.toHaveBeenCalled();
  });
  it('account lookup pending: Ranked reads Ranked, is disabled and starts no search a guest would fail', () => {
    const t = setup(SIGNED_OUT, { ready: false });
    expect(t.$('oc-ranked').querySelector('.mode-name')!.textContent).toBe(t$('menu.online.ranked'));
    expect(t.$('oc-ranked').disabled).toBe(true);
    t.$('oc-ranked').click();
    expect(t.ranked).not.toHaveBeenCalled();
  });
});

describe('online card: Ranked and lobby (#1426)', () => {
  it('signed in: Ranked starts the ranked search from the play screen', () => {
    const t = setup(SIGNED_IN);
    expect(t.$('oc-ranked').querySelector('.mode-name')!.textContent).toBe(t$('menu.online.ranked'));
    t.$('oc-ranked').click();
    expect(t.ranked).toHaveBeenCalledTimes(1);
    expect(t.open).toHaveBeenCalledWith('play');
    expect(t.router.visible()).toBe('m-online-status');
  });
  it('signed out: Ranked reads "Für Ranked anmelden" and opens sign-in, never the ranked search', () => {
    const t = setup(SIGNED_OUT);
    expect(t.$('oc-ranked').hidden).toBe(false);
    expect(t.$('oc-ranked').querySelector('.mode-name')!.textContent).toBe(t$('menu.online.rankedSignIn'));
    t.$('oc-ranked').click();
    expect(t.signIn).toHaveBeenCalledTimes(1);
    expect(t.ranked).not.toHaveBeenCalled();
    expect(t.router.visible()).toBe('m-sub');
  });
  it.each([['no account service', null], ['accounts disabled', { enabled: false, session: null }]] as const)('accounts off (%s): Ranked is not rendered, Quick-Match and Freund einladen are', (_name, account) => {
    const t = setup(account);
    expect(t.$('oc-ranked').hidden).toBe(true);
    expect(t.$('oc-quick').hidden).toBe(false);
    expect(t.$('oc-friend').hidden).toBe(false);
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
    expect(t.open).toHaveBeenCalledWith('play');
    expect(t.router.visible()).toBe('m-online-status');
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
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.id).toBe('oc-quick');
  });

  it('a later click on the play screen replaces a pending return target', () => {
    const t = setup();
    t.modes.returnFocus('oc-quick');
    t.modes.el.click();
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.id).toBe('oc-quick');
    t.modes.returnFocus('oc-quick');
    t.$('oc-friend').click();
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.id).toBe('oc-friend');
  });
});

// The label is the only mutable part: account and locale changes must keep each tile's picture.
describe('Online search tiles (#1888)', () => {
  it('uses the mode tile structure, with different decorative pictures and a label below each (three tiles since #2588)', () => {
    const t = setup(SIGNED_OUT);
    for (const id of ['oc-quick', 'oc-ranked', 'oc-friend', 'oc-team', 'oc-cup']) {
      const tile = t.$(id);
      expect(tile.classList.contains('modebtn'), id).toBe(true);
      // Ranked also holds the place as its tag (#2588, #3084), hidden until a place is known; 2v2 says it is with a friend (#3248).
      expect(tile.children.map(n => n.className), id).toEqual(['mode-scene', ...(id === 'oc-ranked' || id === 'oc-team' ? ['mode-tag'] : []), 'mode-name', ...(id === 'oc-team' ? ['mode-flag'] : [])]);
      expect(tile.children[0].getAttribute('aria-hidden')).toBe('true');
    }
    t.modes.render();
    expect(new Set(['oc-quick', 'oc-ranked', 'oc-friend', 'oc-team', 'oc-cup'].map(id => t.$(id).querySelector('canvas')!.getAttribute('data-scene'))).size).toBe(5);
  });
  it('blocked Online tiles are skipped by initial keyboard focus: it lands on Try again', () => {
    const t = setup(SIGNED_IN, { reach: 'unreachable' });
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.id).toBe('oc-retry');
  });
  it('cancelling Ranked returns focus to Ranked without starting an offline match setup', () => {
    const t = setup(SIGNED_IN);
    t.$('oc-ranked').click();
    expect(t.router.visible()).toBe('m-online-status');
    t.popTo('m-sub');
    expect(t.doc.activeElement?.id).toBe('oc-ranked');
    expect(t.ranked).toHaveBeenCalledTimes(1);
  });
});

describe('online card: the three big buttons and the Ranked place (#2588)', () => {
  const place = (t: ReturnType<typeof setup>) => t.$('oc-ranked-place');
  const LISTED = { state: 'listed', row: { rank: 42 } };
  it('has no leaderboard link: the home screen owns the way to the leaderboard', () => {
    const t = setup(SIGNED_IN);
    expect(t.doc.getElementById('oc-leaderboard')).toBeNull();
    expect(t.modes.el.querySelectorAll('.oc-link')).toHaveLength(0);
  });
  it('Invite a friend is a big tile like Quick-Match and Ranked: picture and name, in one row, for a guest too (it opens the lobby: see the Back test above)', () => {
    for (const account of [SIGNED_IN, SIGNED_OUT]) {
      const t = setup(account);
      const [quick, ranked, friend] = ['oc-quick', 'oc-ranked', 'oc-friend'].map(id => t.$(id));
      for (const tile of [quick, ranked, friend]) {
        expect(tile.classList.contains('modebtn'), `#${tile.id} is a modebtn`).toBe(true);
        expect(tile.querySelector('.mode-scene'), `#${tile.id} has a picture`).not.toBeNull();
        expect(tile.querySelector('.mode-name'), `#${tile.id} has a name`).not.toBeNull();
      }
      expect(friend.querySelector('.mode-name')!.getAttribute('data-i18n')).toBe('menu.online.friend');
      expect(quick.parent).toBe(friend.parent);   // one row: the three tiles share the card
      expect(ranked.parent).toBe(friend.parent);
    }
  });
  it('a listed player sees the place under Ranked, in the profile chip wording', () => {
    const t = setup(SIGNED_IN, { board: { me: LISTED } });
    expect(place(t).hidden).toBe(false);
    expect(place(t).textContent).toBe(t$('screens.profile.rank', { rank: 42 }));
    expect(t.$('oc-ranked').querySelector('.mode-name')!.textContent).toBe(t$('menu.online.ranked'));
  });
  it.each([['no board read yet', undefined], ['unrated', { state: 'unrated' }], ['hidden', { state: 'hidden', rating: 1, games: 1, provisional: true }], ['inactive', { state: 'inactive' }]])('without a place (%s) Ranked shows its name alone', (_name, me) => {
    const t = setup(SIGNED_IN, me ? { board: { me } } : {});
    expect(place(t).hidden).toBe(true);
    expect(place(t).textContent).toBe('');
  });
  it('the place of another board profile is not the active profile\'s place', () => {
    const t = setup(SIGNED_IN, { board: { me: LISTED, boardProfileId: 'other' } });
    expect(place(t).hidden).toBe(true);
  });
  it('signed out: Sign in for Ranked, no place', () => {
    const t = setup(SIGNED_OUT, { board: { me: LISTED } });
    expect(t.$('oc-ranked').querySelector('.mode-name')!.textContent).toBe(t$('menu.online.rankedSignIn'));
    expect(place(t).hidden).toBe(true);
  });
  it('the place appears when the board answers, and follows a new rank, without a click', () => {
    const t = setup(SIGNED_IN);
    expect(place(t).hidden).toBe(true);
    t.setBoard(LISTED);
    expect(place(t).textContent).toBe(t$('screens.profile.rank', { rank: 42 }));
    t.setBoard({ state: 'listed', row: { rank: 7 } });
    expect(place(t).textContent).toBe(t$('screens.profile.rank', { rank: 7 }));
  });
  it('the place stays while the server is unreachable; the three buttons are disabled', () => {
    const t = setup(SIGNED_IN, { reach: 'unreachable', board: { me: LISTED } });
    expect(place(t).hidden).toBe(false);
    expect(t.$('oc-friend').disabled).toBe(true);
  });
  it('2926 with a Turbo rating the tile names the mode played last; before that it reads as today', () => {
    const listed = (rank: number) => ({ state: 'listed', row: { rank } }), modes = (turbo: unknown) => ({ classic: listed(3), turbo });
    const shown = (turbo: unknown, lastMode?: 'classic' | 'turbo') => place(setup(SIGNED_IN, { board: { me: listed(3), modes: modes(turbo) }, ...(lastMode ? { lastMode } : {}) })).textContent;
    expect([shown(listed(5), 'turbo'), shown(listed(5), 'classic'), shown({ state: 'unrated' }, 'classic')]).toEqual(['Turbo #5', 'Classic #3', t$('screens.profile.rank', { rank: 3 })]);
  });
  it('the model gives the place to a signed-in player only', () => {
    expect(onlineCardModel(online(), acct(SIGNED_IN), { mode: null, rank: 42 }).rank).toEqual({ mode: null, rank: 42 });
    expect(onlineCardModel(online(), acct(SIGNED_OUT), { mode: null, rank: 42 }).rank).toBeNull();
    expect(onlineCardModel(online(), acct(null), { mode: null, rank: 42 }).rank).toBeNull();
    expect(onlineCardModel(online(), acct(SIGNED_IN, false), { mode: null, rank: 42 }).rank).toBeNull();
  });
});
