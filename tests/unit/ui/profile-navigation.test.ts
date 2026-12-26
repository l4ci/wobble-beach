import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountProfile } from '../../../src/ui/screens/profile';
import { mountStats } from '../../../src/ui/screens/stats';
import { newProfileStats } from '../../../src/profile/model';
import { toast } from '../../../src/ui/components/toast';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { ProfilePorts } from '../../../src/ui/screens/profile';
import type { StatsPorts } from '../../../src/ui/screens/stats';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/chips', () => ({ chips() {} }));
vi.mock('../../../src/ui/components/ball-options', () => ({ ballOptions: () => [] }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
const tabRowMock = vi.hoisted(() => vi.fn());
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: tabRowMock }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

/** Tab ids and the selected id of the last `tabRow` call for this host. */
function tabsOf(host: unknown): { ids: string[]; active: string } {
  const call = [...tabRowMock.mock.calls].reverse().find(c => c[0] === host)!;
  return { ids: (call[1] as { id: string }[]).map(x => x.id), active: call[2] as string };
}

function setup(opts: { purist?: boolean; account?: boolean; preview?: StatsPorts['statsPreview']; openLeaderboard?: () => void } = {}) {
  const { get, document } = fakeDom({ hidden: true, extend: () => ({ add() {}, scrollIntoView() {} }), absent: [/^pf-reset/, 'pf-color', 'pf-board-hintrow', 'pf-board-hint'] });
  vi.stubGlobal('window', { addEventListener() {} });
  vi.stubGlobal('Option', class {});
  const profile = { id: 'p1', name: 'Valid', color: 'Orange' as const, ball: 'ball:white' as const, country: 'DE', inventory: [] as string[], skin: { id: 'bumps', parts: [] as string[] } };
  // Like the router: the shown card is visible, the other cards are hidden.
  const show = vi.fn((id: string) => { for (const card of ['m-profile', 'm-stats']) get(card).hidden = card !== id; });
  const refreshButton = vi.fn(), applyProfileToPlayer1 = vi.fn(), applyColors = vi.fn(), syncProfiles = vi.fn(), render = vi.fn();
  const setName = vi.fn((name: string) => { profile.name = name; });
  const homeReturn = { to: vi.fn(), title: vi.fn() };
  const ctx = fakePorts<ProfilePorts & StatsPorts>({ session: { profile, profiles: [profile], stats: { p1: newProfileStats() }, mode: 'bot' },
    statsPreview: opts.preview,
    query: { features: { achievements: !opts.purist, progression: !opts.purist }, phase: 'menu' }, router: { show }, home: homeReturn,
    recentUnlocks: { ids: () => ['wins'] },
    cloud: opts.account ? {
      account: { view: { enabled: true, session: null, status: 'idle', pendingConfirmation: false, busy: false }, actions: { refresh: vi.fn(async () => {}) } },
      board: { view: () => ({ status: 'off', visibility: 'public', boardProfileId: null, saving: false, countryChangeAt: null }), publicIdOf: () => null },
      leaderboard: { view: () => ({ status: 'off', reply: null }), refresh: vi.fn(async () => {}) },
      friends: { view: () => ({ status: 'off', reply: null, pending: [] }) }, referrals: { view: () => ({ status: 'loading', reply: null }), refresh: vi.fn(async () => {}) },
    } : null,
    actions: { applyProfileToPlayer1, applyColors, openLeaderboard: opts.openLeaderboard }, profileActions: { refreshButton, setName },
    screens: { matchSetup: { render, prepare: vi.fn() }, tournamentSetup: { render, syncProfiles } },
  });
  let stats: ReturnType<typeof mountStats> | undefined;
  const screen = mountProfile(document.createElement() as unknown as HTMLElement, ctx);
  const home = vi.fn(), pauseList = vi.fn();
  stats = mountStats(document.createElement() as unknown as HTMLElement, ctx, from => { if (from === 'pause') pauseList(); else home(); });
  return { ctx, screen, stats, home, homeReturn, pauseList, get, document, show, refreshButton, applyProfileToPlayer1, applyColors, syncProfiles, render, setName, profile };
}

describe('the editor opened by Change on the leaderboard (#2882)', () => {
  it('Close goes back to the leaderboard', () => {
    const openLeaderboard = vi.fn(), s = setup({ openLeaderboard });
    s.screen.show('leaderboard');
    expect(s.screen.from()).toBe('leaderboard');
    expect(s.screen.tab()).toBe('settings');
    s.get('pf-back').fire('click');
    expect(openLeaderboard).toHaveBeenCalledExactlyOnceWith('menu');
  });
  it('a profile still open under the leaderboard keeps its own opener, so Close does not circle between the two', () => {
    const openLeaderboard = vi.fn(), s = setup({ openLeaderboard });
    s.screen.show('step1');
    s.screen.show('leaderboard');
    expect(s.screen.from()).toBe('step1');
    s.get('pf-back').fire('click');
    expect(openLeaderboard).not.toHaveBeenCalled();
    expect(s.homeReturn.to).toHaveBeenCalledWith('m-step1');
  });
});

describe('stats preview', () => {
  const previewed = () => { const st = newProfileStats(); st.smashes = 77; st.touches = 80; return st; };
  it('shows the running game only when opened from the pause list', () => {
    const running = vi.fn(() => previewed());
    const s = setup({ preview: { running } });
    s.stats.show('pause', 'stats');
    expect(running).toHaveBeenCalledExactlyOnceWith('p1');
    expect(s.get('pf-stats').innerHTML).toContain('77');
  });
  it('shows stored stats only when opened from the menu', () => {
    const running = vi.fn(() => previewed());
    const s = setup({ preview: { running } });
    s.stats.show('menu', 'stats');
    expect(running).not.toHaveBeenCalled();
    expect(s.get('pf-stats').innerHTML).not.toContain('77');
  });
  it('falls back to stored stats when no game is running', () => {
    const s = setup({ preview: { running: () => null } });
    s.ctx.session.stats.p1.seconds = 60;
    s.stats.show('pause', 'stats');
    expect(s.get('pf-stats').innerHTML).toContain('0 : 0');
  });
});

describe('profile navigation lifecycle', () => {
  it('updates the visible account tag when a delayed board read selects another profile', () => {
    const s = setup({ account: true });
    Object.assign(s.ctx.cloud!.account.view, { session: { accountId: 'a', isAdmin: false, csrfToken: 'c', tag: 4821 } });
    s.ctx.session.profiles.push({ ...s.ctx.session.profile!, id: 'p2', name: 'Bo' });
    const view = { status: 'ready' as const, visibility: 'public' as const, boardProfileId: 'p1', saving: false, countryChangeAt: null };
    s.screen.show('step1', 'account');
    expect(s.get('account-tag-value').textContent).toBe('Valid#4821');
    s.ctx.cloud!.board = { view: () => view, setVisibility: async () => {}, choose: async () => {}, publicIdOf: () => null };
    view.boardProfileId = 'p2';
    s.screen.renderBoard();
    expect(s.get('account-tag-value').textContent).toBe('Bo#4821');
    s.get('m-profile').hidden = true;
    view.boardProfileId = 'p1'; s.screen.renderBoard();
    expect(s.get('account-tag-value').textContent).toBe('Bo#4821');
  });

  it('restores the saved valid name on fresh entry even when the input retained focus', () => {
    const s = setup(); s.screen.show('step1');
    s.get('pf-name').value = ''; s.document.activeElement = s.get('pf-name');
    s.screen.show('step1');
    expect(s.get('pf-name').value).toBe('Valid');
  });
  it('sets a typed name cut between whole characters and ignores one that cleans to nothing (#2781)', () => {
    const s = setup();
    s.screen.show('step1');
    s.get('pf-name').fire('input', { target: { value: ' ' + 'a'.repeat(17) + '😀' } });
    expect(s.setName.mock.calls).toEqual([['a'.repeat(17)]]);
    s.get('pf-name').fire('input', { target: { value: '\u0000 ' } });
    expect(s.setName).toHaveBeenCalledTimes(1);
  });
  it('publishes actual tab changes and preserves valid edits through tab history', () => {
    const s = setup(); s.screen.show('step2');
    expect(s.screen).toHaveProperty('tab', expect.any(Function));
    const changed = vi.fn(); s.screen.onTabChange = changed;
    s.get('pf-name').fire('input', { target: { value: 'Edited' } });
    s.screen.setTab('settings'); s.screen.setTab('settings');
    expect(s.screen.tab()).toBe('settings');
    expect(s.profile.name).toBe('Edited');
    expect(s.get('pf-back').textContent).toContain('Schließen');
    expect(changed).not.toHaveBeenCalled();
  });
  it.each(['step2', 'tour'] as const)('leaves %s with cleanup but without navigating or rendering the parent', from => {
    const s = setup(); s.screen.show(from);
    s.get('pf-name').fire('input', { target: { value: 'Edited' } }); s.get('pf-del').hidden = true;
    s.show.mockClear();
    expect(s.screen).toHaveProperty('leave', expect.any(Function));
    expect(() => { s.screen.leave(); s.screen.leave(); }).not.toThrow();
    expect(s.show).not.toHaveBeenCalled(); expect(s.render).not.toHaveBeenCalled(); expect(s.homeReturn.to).not.toHaveBeenCalled();
    expect(s.homeReturn.title).toHaveBeenCalled();
    expect(s.refreshButton).toHaveBeenCalledOnce(); expect(s.get('pf-del').hidden).toBe(false);
    expect(s.applyProfileToPlayer1).toHaveBeenCalledTimes(from === 'step2' ? 1 : 0);
    expect(s.applyColors).toHaveBeenCalledTimes(from === 'step2' ? 1 : 0);
    expect(s.syncProfiles).toHaveBeenCalledTimes(from === 'tour' ? 1 : 0);
    expect(toast).toHaveBeenCalledTimes(1);
    s.screen.show(from);
    expect(s.get('pf-back').textContent).not.toContain('Speichern');
    expect(s.profile.name).toBe('Edited');
  });
});

describe('profile deletion box', () => {
  it('forgets the unsaved edit when the last profile goes: a later leave says nothing (#2785)', () => {
    vi.useFakeTimers();
    try {
      const s = setup(), onboarding = vi.fn(), session = s.ctx.session as { profile: unknown; profiles: unknown[] };
      s.ctx.profileActions.deleteActive = () => { session.profile = null; session.profiles = []; return s.profile as never; };
      Object.assign(s.ctx.screens, { onboarding: { render: onboarding } });
      s.screen.show('step1');
      s.get('pf-name').fire('input', { target: { value: 'Edited' } });
      s.get('pf-del').click(); vi.advanceTimersByTime(5000); s.get('pf-del-go').click();
      expect(onboarding).toHaveBeenCalledOnce();
      s.screen.leave();
      expect(toast).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it('names the active profile, collapses on re-entry and names the new profile on reopen', () => {
    const s = setup(); s.screen.show('step1');
    s.get('pf-del').fire('click');
    expect(s.get('pf-del-box').hidden).toBe(false); expect(s.get('pf-del-text').textContent).toContain('Valid');
    s.profile.name = 'Mia'; s.screen.reopen('settings');
    expect(s.get('pf-del-box').hidden).toBe(true); expect(s.get('pf-del-go').disabled).toBe(true);
    s.get('pf-del').fire('click');
    expect(s.get('pf-del-text').textContent, 'expected #pf-del-text to contain Mia').toContain('Mia');
  });
});

describe('player overlay in purist mode', () => {
  it('keeps the Konto chip with the account service, drops the pill and titles the overlay "Spieler"', () => {
    const s = setup({ purist: true, account: true });
    s.screen.show('step1');
    s.get('pf-head').hidden = false;
    expect(tabsOf(s.get('pf-tabs')).ids).toEqual(['settings', 'account']);
    expect(s.get('pf-tabs').hidden).toBe(false);
    expect(s.get('pf-head').style).toMatchObject({ display: 'none' });
    expect(s.get('m-title').textContent).toBe('Spieler');
    s.screen.setTab('account');
    expect(s.screen.tab()).toBe('account');
    expect(s.get('m-title').textContent).toBe('Spieler');
  });
  it('hides the whole tab row without the account service', () => {
    const s = setup({ purist: true });
    s.get('pf-tabs').hidden = false;
    s.screen.show('step1');
    expect(tabsOf(s.get('pf-tabs')).ids).toEqual(['settings']);
    expect(s.get('pf-tabs').hidden, 'a lone Profil tab is no tab row').toBe(true);
    s.screen.setTab('account');
    expect(s.screen.tab()).toBe('settings');
  });
});

describe('stats screen in purist mode', () => {
  it('hides the Erfolge chip and always shows the Statistik title', () => {
    const s = setup({ purist: true });
    s.stats.show('menu', 'ach');
    expect(s.stats.tab()).toBe('stats');
    expect(tabsOf(s.get('st-tabs')).ids).toEqual(['stats']);
    expect(s.get('m-title').textContent).toBe('Statistik');
  });
  it('switches the title with the chip outside purist mode (the tab row is the pause list\'s, #2325 T4)', () => {
    const s = setup();
    s.stats.show('pause', 'ach');
    expect(s.get('m-title').textContent).toBe('Erfolge');
    expect(tabsOf(s.get('st-tabs'))).toEqual({ ids: ['stats', 'ach'], active: 'ach' });
    s.stats.setTab('stats');
    expect(s.get('m-title').textContent).toBe('Statistik');
  });
});

describe('stats screen close', () => {
  it('calls the menu-home callback when the menu opened it', () => {
    const s = setup();
    s.stats.show('menu', 'ach');
    expect(s.stats.tab()).toBe('ach');
    s.get('st-back').fire('click');
    expect(s.home).toHaveBeenCalledOnce();
    expect(s.show).not.toHaveBeenCalledWith('m-profile');
  });
});

describe('achievement order by origin', () => {
  const icons = (html: string) => [...html.matchAll(/data-ach="(\w+)"/gu)].map(m => m[1]);
  it('moves recent unlocks first only from the pause list', () => {
    const s = setup();
    s.stats.show('menu', 'ach');
    const fixed = icons(s.get('pf-ach').innerHTML);
    s.stats.show('pause', 'ach');
    const moved = icons(s.get('pf-ach').innerHTML);
    expect(moved[0]).toBe('wins');
    expect([...moved].sort()).toEqual([...fixed].sort());
    s.stats.show('menu', 'ach');
    expect(icons(s.get('pf-ach').innerHTML)).toEqual(fixed);
  });
});

describe('stats screen opened from the pause list', () => {
  it('returns to the pause list from either chip and forgets its origin', () => {
    const s = setup();
    s.stats.show('pause', 'stats');
    s.stats.setTab('ach');
    s.stats.setTab('stats');
    expect(s.stats.from()).toBe('pause');
    s.get('st-back').fire('click');
    expect(s.pauseList).toHaveBeenCalledOnce();
    expect(s.home).not.toHaveBeenCalled();
    expect(s.stats.from()).toBe('menu');
  });
});

describe('header rank (#1388)', () => {
  /** A click whose target sits inside the element matching `selector`. */
  const inside = (selector: string) => ({ closest: (sel: string) => (sel === selector ? {} : null) });
  it('a click on the rank button opens the leaderboard with the profile as opener', () => {
    const openLeaderboard = vi.fn();
    const s = setup({ openLeaderboard });
    s.screen.show('step1');
    s.get('pf-head').fire('click', { target: inside('#pf-rank') });
    expect(openLeaderboard).toHaveBeenCalledExactlyOnceWith('profile');
  });
  it('a click elsewhere in the header opens nothing', () => {
    const openLeaderboard = vi.fn();
    const s = setup({ openLeaderboard });
    s.screen.show('step1');
    s.get('pf-head').fire('click', { target: inside('.lvring') });
    expect(openLeaderboard).not.toHaveBeenCalled();
  });
});
