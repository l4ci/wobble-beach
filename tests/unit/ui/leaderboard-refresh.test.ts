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
function screen(view: unknown = { status: 'ready', reply: reply({ state: 'unrated' }) }, more: { phase?: string; boardProfileId?: string; online?: { reach: string; conn: { phase: string } } } = {}) {
  /** A closed menu hides every node's ancestor. */
  const menu = { closed: false };
  const dom = fakeDom({ hidden: true, document: { hidden: false }, extend: () => ({ closest: (sel: string) => (sel === '.hidden' && menu.closed ? {} : null) }) });
  const setMenuClosed = (closed: boolean) => { menu.closed = closed; };
  const refresh = vi.fn(async (_opts?: { background?: boolean }) => {});
  const online = more.online ?? { reach: 'ok', conn: { phase: 'idle' } }, returnFocus = vi.fn();
  const actions = { online: { ranked: vi.fn() }, showProfile: vi.fn() }, status = vi.fn(), account = vi.fn();
  const open = vi.fn((_state: () => LeaderboardScreenState) => {}), svcClose = vi.fn(), left = vi.fn();
  const ctx = {
    router: { show: (id: string) => { dom.get(id).hidden = false; }, onShown: () => {} },
    cloud: { leaderboard: { view: () => view, refresh, open, close: svcClose, scope: () => 'global', select: () => {}, mode: () => (view as { reply?: { mode?: string } }).reply?.mode ?? 'classic' },
      board: { view: () => ({ visibility: 'public', boardProfileId: more.boardProfileId ?? null }) }, account: { open: account, ready: true, view: { enabled: true, session: {} } } },
    session: { profile: look('p-ada', 'Orange'), profiles: [look('p-ada', 'Orange'), look('p-bo', 'Blau')] },
    query: { features: { skins: true }, phase: more.phase ?? 'menu', online }, actions, screens: { onlineStatus: { open: status }, modeSelect: { returnFocus } },
  } as unknown as LeaderboardPorts;
  const handle = mountLeaderboard(dom.root, ctx, left);
  /** The router hides the screen (any way out, not only Back). */
  const close = () => { dom.get('m-leaderboard').hidden = true; };
  const back = () => { dom.get('lb-back').fire('click'); };
  return { ...dom, actions, status, returnFocus, account, setMenuClosed, handle, refresh, open, svcClose, left, close, back };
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
  it.each(['classic', 'turbo'] as const)('Play on the %s board searches in this mode (#2926)', mode => {
    const me = { state: 'unrated' }, s = screen({ status: 'ready', reply: reply(me, { mode, modes: { classic: me, turbo: me } }) }); s.handle.show();
    s.get('lb-play').click();
    expect(s.actions.online.ranked).toHaveBeenCalledExactlyOnceWith(mode);
  });
  it('Play Ranked starts the search as the Play menu does', () => {
    const s = screen(); s.handle.show();
    s.get('lb-play').click();
    expect(s.actions.online.ranked).toHaveBeenCalledTimes(1);
    expect(s.status).toHaveBeenCalledExactlyOnceWith('play');
    expect(s.returnFocus).toHaveBeenCalledExactlyOnceWith('oc-ranked');   // where the focus lands after Cancel, as from the Ranked tile
  });
  // Ranked resets the online session: over a running search or a found match it would drop it.
  it.each([
    ['a search runs', { reach: 'ok', conn: { phase: 'waiting' } }], ['a match is found', { reach: 'ok', conn: { phase: 'found' } }],
    ['the server is unreachable', { reach: 'unreachable', conn: { phase: 'idle' } }], ['the browser is offline', { reach: 'offline', conn: { phase: 'idle' } }],
  ])('Play Ranked is disabled while %s, as in the Play menu, and comes back after it', (_name, online) => {
    const s = screen(undefined, { online }); s.handle.show();
    expect(s.get('lb-foot').innerHTML).toMatch(/id="lb-play"[^>]* disabled/);
    s.get('lb-play').click();
    expect(s.actions.online.ranked).not.toHaveBeenCalled();
    Object.assign(online, { reach: 'ok', conn: { phase: 'idle' } }); s.handle.render();
    expect(s.get('lb-foot').innerHTML).not.toContain('disabled');
    s.get('lb-play').click();
    expect(s.actions.online.ranked).toHaveBeenCalledTimes(1);
  });
  it('a match under the screen offers no search', () => {
    const s = screen(undefined, { phase: 'paused' }); s.handle.show();
    expect(s.get('lb-foot').innerHTML).not.toContain('lb-play');
  });
  it('Change opens the account at the visibility, Sign in the account', () => {
    const s = screen({ status: 'ready', reply: reply({ state: 'hidden', rating: 1200, games: 20, provisional: false }) }); s.handle.show();
    s.get('lb-change').click();
    expect(s.account).toHaveBeenCalledExactlyOnceWith('visibility');
    expect(s.actions.showProfile).not.toHaveBeenCalled();
    const g = screen({ status: 'ready', reply: reply({ state: 'guest' }) }); g.handle.show();
    g.get('lb-signin').click();
    expect(g.account).toHaveBeenCalledExactlyOnceWith();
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
  it('the figure of an empty board gets a look: no picture is drawn without one (#3253)', () => {
    vi.mocked(paintBeachPictures).mockClear();
    const s = screen(); s.handle.show();
    expect(s.get('lb-body').innerHTML).toContain('empty-scene');
    const body = vi.mocked(paintBeachPictures).mock.calls.filter(([host]) => (host as unknown as { innerHTML: string }).innerHTML.includes('empty-scene'));
    expect(body.map(([, looks]) => looks.length)).toEqual([1]);
  });
  it('a re-render of the same view paints nothing again, so nodes and focus stay (#1414 AC-4)', () => {
    const s = screen(); s.handle.show();
    const painted = vi.mocked(paintBeachPictures).mock.calls.length;
    s.handle.render(); s.handle.render();
    expect(vi.mocked(paintBeachPictures).mock.calls.length).toBe(painted);
  });
});

// A background reload replaces the list: the player at place 40 must stay there.
describe('a reload keeps the place of the reader', () => {
  const link = (id: string) => `#/p/${id.padEnd(22, 'A')}`;
  const rows = (rating: number) => Array.from({ length: 45 }, (_, i) => ({ rank: i + 1, name: `P${i}`, country: 'DE', rating: rating - i, games: 30, provisional: false, you: false, publicId: `P${i}`.padEnd(22, 'A') }));
  function mounted() {
    let markup = '', nodes = new Map<string, { scrollTop: number; id: string; disabled: boolean; getAttribute: () => string | null; focus: ReturnType<typeof vi.fn> }>();
    let scope = 'global', view = { status: 'ready', reply: reply({ state: 'unrated' }, { top: rows(1700) }) };
    /** Nodes live as long as the markup of the body. */
    const node = (host: { innerHTML: string }, selector: string) => {
      if (host.innerHTML !== markup) { markup = host.innerHTML; nodes = new Map(); }
      const href = /^a\[href="(.*)"\]$/.exec(selector)?.[1];
      if (href !== undefined && !markup.includes(`href="${href}"`)) return null;
      if (!nodes.has(selector)) nodes.set(selector, { scrollTop: 0, id: '', disabled: false, getAttribute: () => href ?? null, focus: vi.fn() });
      return nodes.get(selector)!;
    };
    const dom = fakeDom({ hidden: true, document: { hidden: false, activeElement: null }, extend: id => id === 'lb-body' ? {
      querySelector(this: { innerHTML: string }, selector: string) { return node(this, selector); },
      contains: (el: unknown) => el !== null && [...nodes.values()].includes(el as never),
    } : {} });
    const handle = mountLeaderboard(dom.root, {
      router: { show: (id: string) => { dom.get(id).hidden = false; }, onShown: () => {} }, session: { profile: null, profiles: [] }, query: { features: { skins: true }, phase: 'menu', online: { reach: 'ok', conn: { phase: 'idle' } } },
      cloud: { leaderboard: { view: () => view, refresh: vi.fn(), open: vi.fn(), close: vi.fn(), scope: () => scope, select: vi.fn(), mode: () => 'classic' }, board: { view: () => ({ visibility: 'public', boardProfileId: null }) }, account: { open: vi.fn(), ready: true, view: { enabled: true, session: {} } } },
    } as unknown as LeaderboardPorts, vi.fn());
    handle.show();
    const at = (selector: string) => node(dom.get('lb-body'), selector)!;
    return { at, focused: (el: unknown) => { Object.assign(document, { activeElement: el }); }, back: dom.get('lb-back'), reload: (top: unknown[], next = scope) => { scope = next; view = { status: 'ready', reply: reply({ state: 'unrated' }, { top, regional: [{ scope: 'country', region: 'DE', top, me: { state: 'unrated' } }] }) }; handle.render(); } };
  }
  it('both scrollers and the focused name stay', () => {
    const m = mounted();
    m.at('.lb-split').scrollTop = 120; m.at('.lb-board').scrollTop = 900;
    m.focused(m.at(`a[href="${link('P39')}"]`));
    m.reload(rows(1650));
    expect([m.at('.lb-split').scrollTop, m.at('.lb-board').scrollTop]).toEqual([120, 900]);
    expect(m.at(`a[href="${link('P39')}"]`).focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });
  it('a focused name that left the board hands the focus to Close', () => {
    const m = mounted(), focus = vi.spyOn(m.back, 'focus');
    m.focused(m.at(`a[href="${link('P39')}"]`));
    m.reload(rows(1650).slice(0, 10));
    expect(focus).toHaveBeenCalledTimes(1);
  });
  it('another tab starts at the top, also with the same players', () => {
    const m = mounted();
    m.reload(rows(1700));
    m.at('.lb-split').scrollTop = 120; m.at('.lb-board').scrollTop = 900;
    m.reload(rows(1700), 'country');
    expect([m.at('.lb-split').scrollTop, m.at('.lb-board').scrollTop]).toEqual([0, 0]);
  });
});
