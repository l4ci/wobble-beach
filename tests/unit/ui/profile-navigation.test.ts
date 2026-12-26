import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountProfile } from '../../../src/ui/screens/profile';
import { mountStats } from '../../../src/ui/screens/stats';
import { newProfileStats } from '../../../src/profile/model';
import { toast } from '../../../src/ui/components/toast';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { BoardView } from '../../../src/ui/contracts/board';
import type { ProfilePorts } from '../../../src/ui/screens/profile';
import type { StatsPorts } from '../../../src/ui/screens/stats';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
const tabRowMock = vi.hoisted(() => vi.fn());
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: tabRowMock }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

/** Tab ids and the selected id of the last `tabRow` call for this host. */
function tabsOf(host: unknown): { ids: string[]; active: string } {
  const call = [...tabRowMock.mock.calls].reverse().find(c => c[0] === host)!;
  return { ids: (call[1] as { id: string }[]).map(x => x.id), active: call[2] as string };
}

function setup(opts: { purist?: boolean; preview?: StatsPorts['statsPreview']; phase?: 'menu' | 'paused'; board?: BoardView } = {}) {
  const { get, document } = fakeDom({ hidden: true, absent: [/^pf-tab/, /^pf-board/, 'pf-head', 'pf-list', 'pf-new', 'pf-account', 'pf-invite'] });
  vi.stubGlobal('window', { addEventListener() {} });
  vi.stubGlobal('Option', class {});
  const profile = { id: 'p1', name: 'Valid', color: 'Orange' as const, ball: 'ball:white' as const, country: 'DE', inventory: [] as string[], skin: { id: 'bumps', parts: [] as string[] } };
  // Like the router: the shown card is visible, the other cards are hidden.
  const show = vi.fn((id: string) => { for (const card of ['m-profile', 'm-stats', 'm-me']) get(card).hidden = card !== id; });
  const refreshButton = vi.fn(), applyProfileToPlayer1 = vi.fn(), applyColors = vi.fn(), syncProfiles = vi.fn(), render = vi.fn();
  const setName = vi.fn((name: string) => { profile.name = name; });
  const showOwnProfile = vi.fn();
  const homeReturn = { to: vi.fn(), title: vi.fn() };
  const ctx = fakePorts<ProfilePorts & StatsPorts>({ session: { profile, profiles: [profile], stats: { p1: newProfileStats() }, mode: 'bot' },
    statsPreview: opts.preview,
    query: { features: { achievements: !opts.purist, progression: !opts.purist }, phase: opts.phase ?? 'menu' }, router: { show }, home: homeReturn,
    recentUnlocks: { ids: () => ['wins'] },
    cloud: opts.board ? { account: { view: { enabled: true, session: null, status: 'idle', pendingConfirmation: false, busy: false } }, board: { view: () => opts.board! } } : null,
    actions: { applyProfileToPlayer1, applyColors, showOwnProfile }, profileActions: { refreshButton, setName },
    screens: { matchSetup: { render, prepare: vi.fn() }, tournamentSetup: { render, syncProfiles } },
  });
  let stats: ReturnType<typeof mountStats> | undefined;
  const screen = mountProfile(document.createElement() as unknown as HTMLElement, ctx);
  const home = vi.fn(), pauseList = vi.fn();
  stats = mountStats(document.createElement() as unknown as HTMLElement, ctx, from => { if (from === 'pause') pauseList(); else home(); });
  return { ctx, screen, stats, home, homeReturn, pauseList, get, document, show, refreshButton, applyProfileToPlayer1, applyColors, syncProfiles, render, setName, showOwnProfile, profile };
}

describe('closing the editor', () => {
  it.each(['pf-back', 'pf-done'])('%s goes back to My profile when Edit opened it', id => {
    const s = setup();
    s.screen.show('card');
    expect(s.screen.from()).toBe('card');
    s.get(id).click();
    expect(s.showOwnProfile).toHaveBeenCalledOnce();
    expect(s.homeReturn.to).not.toHaveBeenCalled();
  });
  it.each(['pf-back', 'pf-done'])('%s goes home from a direct address', id => {
    const s = setup();
    s.screen.show('step1');
    s.get(id).click();
    expect(s.homeReturn.to).toHaveBeenCalledExactlyOnceWith('m-step1');
    expect(s.showOwnProfile).not.toHaveBeenCalled();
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
  it('repaints the country lock when a delayed board read names this profile, only while the editor is visible (#1699)', () => {
    const board: BoardView = { status: 'ready', visibility: 'public', boardProfileId: 'p2', saving: false, countryChangeAt: Date.now() + 86_400_000 };
    const s = setup({ board });
    s.screen.show('step1');
    expect(s.get('pf-country').disabled).toBe(false);
    expect(s.get('pf-country-lock').hidden).toBe(true);
    Object.assign(board, { boardProfileId: 'p1' }); s.screen.renderBoard();
    expect(s.get('pf-country').disabled).toBe(true);
    expect(s.get('pf-country-lock').hidden).toBe(false);
    expect(s.get('pf-country').getAttribute('aria-describedby')).toBe('pf-country-lock');
    s.get('m-profile').hidden = true;
    Object.assign(board, { boardProfileId: 'p2' }); s.screen.renderBoard();
    expect(s.get('pf-country').disabled).toBe(true);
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
  it('is offered in the menu but not mid-game, where deleting would change the active player', () => {
    vi.useFakeTimers();
    try {
      for (const phase of ['menu', 'paused'] as const) {
        const s = setup({ phase }), deleteActive = vi.fn(() => s.profile as never);
        s.ctx.profileActions.deleteActive = deleteActive;
        s.screen.show('step1');
        expect(s.get('pf-delgrp').style.display, phase).toBe(phase === 'menu' ? '' : 'none');
        s.get('pf-del').click(); vi.advanceTimersByTime(5000); s.get('pf-del-go').click();
        expect(deleteActive, phase).toHaveBeenCalledTimes(phase === 'menu' ? 1 : 0);
      }
    } finally { vi.useRealTimers(); }
  });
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
    s.profile.name = 'Mia'; s.screen.show('step1');
    expect(s.get('pf-del-box').hidden).toBe(true); expect(s.get('pf-del-go').disabled).toBe(true);
    s.get('pf-del').fire('click');
    expect(s.get('pf-del-text').textContent, 'expected #pf-del-text to contain Mia').toContain('Mia');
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
