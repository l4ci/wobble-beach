import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountLeaderboard, type LeaderboardPorts } from '../../../src/ui/screens/leaderboard';
import type { LeaderboardScreenState } from '../../../src/ui/contracts/leaderboard';
import { paintBeachPictures } from '../../../src/ui/components/beach-picture';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/beach-picture', async original => ({ ...await original<typeof import('../../../src/ui/components/beach-picture')>(), paintBeachPictures: vi.fn(() => null) }));
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: vi.fn() }));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const reply = (me: unknown, extra: object = {}) => ({ top: [], me, asOf: 1, activeDays: 30, regional: [], ...extra });
const look = (id: string, color: string) => ({ id, name: id, color, country: 'DE', skin: { id: 'bumps', parts: [] } });
function screen(view: unknown = { status: 'ready', reply: reply({ state: 'unrated' }) }, more: { phase?: string; boardProfileId?: string } = {}) {
  /** A closed menu hides every node's ancestor. */
  const menu = { closed: false };
  const dom = fakeDom({ hidden: true, document: { hidden: false }, extend: () => ({ closest: (sel: string) => (sel === '.hidden' && menu.closed ? {} : null) }) });
  const setMenuClosed = (closed: boolean) => { menu.closed = closed; };
  const refresh = vi.fn(async (_opts?: { background?: boolean }) => {});
  const actions = { online: { ranked: vi.fn() }, showProfile: vi.fn() }, status = vi.fn(), account = vi.fn();
  const open = vi.fn((_state: () => LeaderboardScreenState) => {}), svcClose = vi.fn(), left = vi.fn();
  const ctx = {
    router: { show: (id: string) => { dom.get(id).hidden = false; } },
    cloud: { leaderboard: { view: () => view, refresh, open, close: svcClose, scope: () => 'global', select: () => {} },
      board: { view: () => ({ visibility: 'public', boardProfileId: more.boardProfileId ?? null }) }, account: { open: account } },
    session: { profile: look('p-ada', 'Orange'), profiles: [look('p-ada', 'Orange'), look('p-bo', 'Blau')] },
    query: { features: { skins: true }, phase: more.phase ?? 'menu' }, actions, screens: { onlineStatus: { open: status } },
  } as unknown as LeaderboardPorts;
  const handle = mountLeaderboard(dom.root, ctx, left);
  /** The router hides the screen (any way out, not only Back). */
  const close = () => { dom.get('m-leaderboard').hidden = true; };
  const back = () => { dom.get('lb-back').fire('click'); };
  return { ...dom, actions, status, account, setMenuClosed, handle, refresh, open, svcClose, left, close, back };
}

describe('leaderboard screen and its reload (#1414, #1438)', () => {
  it('show opens the reload through the service; the state it reads follows the screen and the menu (AC-3)', () => {
    const s = screen();
    s.handle.show('direct');
    expect(s.open).toHaveBeenCalledTimes(1);
    const state = s.open.mock.calls[0]![0];
    expect(state()).toBe('shown');
    s.setMenuClosed(true);
    expect(state()).toBe('covered');
    s.close();
    expect(state()).toBe('closed');
  });
  it('Back closes the reload through the service before it leaves (AC-3)', () => {
    const s = screen();
    s.handle.show('direct');
    s.back();
    expect(s.svcClose).toHaveBeenCalledTimes(1);
    expect(s.left).toHaveBeenCalledTimes(1);
  });
});

describe('the bar and its buttons (#2882)', () => {
  it('has no bar before a reply and without an account server; the tabs stand only beside a regional board (AC-4)', () => {
    for (const view of [{ status: 'loading', reply: null }, { status: 'error', reply: null }, { status: 'off', reply: null }]) {
      const s = screen(view); s.handle.show();
      expect(s.get('lb-foot').hidden, view.status).toBe(true);
      expect(s.get('lb-scopes').hidden, view.status).toBe(true);
      expect(s.get('lb-top').hidden, view.status).toBe(view.status === 'off');
    }
    const s = screen(); s.handle.show();
    expect(s.get('lb-foot').hidden).toBe(false);
    expect(s.get('lb-scopes').hidden).toBe(true);
    const r = screen({ status: 'ready', reply: reply({ state: 'unrated' }, { regional: [{ scope: 'country', region: 'DE', top: [], me: { state: 'unrated' } }] }) });
    r.handle.show();
    expect(r.get('lb-scopes').hidden).toBe(false);
  });
  it('Play Ranked starts the search as the Play menu does', () => {
    const s = screen(); s.handle.show();
    s.get('lb-play').click();
    expect(s.actions.online.ranked).toHaveBeenCalledTimes(1);
    expect(s.status).toHaveBeenCalledExactlyOnceWith('play');
  });
  it('a match under the screen offers no search', () => {
    const s = screen(undefined, { phase: 'paused' }); s.handle.show();
    expect(s.get('lb-foot').innerHTML).not.toContain('lb-play');
  });
  it('Change opens the profile editor, Sign in the account', () => {
    const s = screen({ status: 'ready', reply: reply({ state: 'hidden', rating: 1200, games: 20, provisional: false }) }); s.handle.show();
    s.get('lb-change').click();
    expect(s.actions.showProfile).toHaveBeenCalledExactlyOnceWith('leaderboard');
    const g = screen({ status: 'ready', reply: reply({ state: 'guest' }) }); g.handle.show();
    g.get('lb-signin').click();
    expect(g.account).toHaveBeenCalledTimes(1);
  });
  it('the wobble is the profile that stands on the board, else the active one', () => {
    const fills = () => vi.mocked(paintBeachPictures).mock.calls.flatMap(([, looks]) => looks.map(l => l.fill));
    screen(undefined, { boardProfileId: 'p-bo' }).handle.show();
    const bo = fills(); vi.mocked(paintBeachPictures).mockClear();
    screen().handle.show();
    expect(new Set(bo).size).toBe(1);
    expect(new Set(fills()).size).toBe(1);
    expect(fills()[0]).not.toBe(bo[0]);
  });
  it('a re-render of the same view paints nothing again, so nodes and focus stay (#1414 AC-4)', () => {
    const s = screen(); s.handle.show();
    const painted = vi.mocked(paintBeachPictures).mock.calls.length;
    s.handle.render(); s.handle.render();
    expect(vi.mocked(paintBeachPictures).mock.calls.length).toBe(painted);
  });
});
