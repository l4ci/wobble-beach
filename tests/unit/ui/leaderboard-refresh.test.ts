import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEADERBOARD_RELOAD_MS, mountLeaderboard, type LeaderboardPorts } from '../../../src/ui/screens/leaderboard';
import { toggleSwitch } from '../../../src/ui/components/toggle-switch';
import { LEADERBOARD_CACHE_MS } from '../../../packages/server/src/leaderboard';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/toggle-switch', () => ({ toggleSwitch: vi.fn() }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

/** A minimal fake DOM: every id resolves to one recorded node; the document keeps its listeners and `hidden` flag. */
function fakeDom() {
  const menu = { closed: false };
  const node = () => ({ hidden: true, textContent: '', innerHTML: '', addEventListener() {}, querySelector: () => null, setAttribute() {},
    closest: (sel: string) => (sel === '.hidden' && menu.closed ? {} : null) });
  const nodes = new Map<string, ReturnType<typeof node>>();
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; };
  const listeners: Array<() => void> = [];
  const doc = { hidden: false, getElementById: get, addEventListener: (event: string, fn: () => void) => { if (event === 'visibilitychange') listeners.push(fn); } };
  vi.stubGlobal('document', doc);
  const setPageHidden = (hidden: boolean) => { doc.hidden = hidden; for (const fn of listeners) fn(); };
  const setMenuClosed = (closed: boolean) => { menu.closed = closed; };
  return { get, setPageHidden, setMenuClosed, root: { insertAdjacentHTML() {} } as unknown as HTMLElement };
}

function screen(board?: LeaderboardPorts['board']) {
  const dom = fakeDom();
  const refresh = vi.fn(async (_opts?: { background?: boolean }) => {});
  const ctx = {
    router: { show: (id: string) => { dom.get(id).hidden = false; } },
    leaderboard: { view: () => ({ status: 'ready', reply: { top: [], me: { state: 'unrated' }, asOf: 1 } }), refresh },
    ...(board ? { board } : {}),
  } as unknown as LeaderboardPorts;
  const handle = mountLeaderboard(dom.root, ctx, () => {});
  const background = () => refresh.mock.calls.filter(([o]) => o?.background === true).length;
  const close = () => { dom.get('m-leaderboard').hidden = true; };
  return { ...dom, handle, refresh, background, close };
}

describe('verified result on an open board (#1470)', () => {
  /**
   * Worst case: the server ranks just before the ticket closes and serves that ranking for `LEADERBOARD_CACHE_MS`; the screen
   * reloads just before the ranking expires and next after `LEADERBOARD_RELOAD_MS`. M02 promises the result within one minute.
   */
  it('server cache plus client reload is at most 60 s (AC-1, AC-2)', () => {
    expect(LEADERBOARD_CACHE_MS + LEADERBOARD_RELOAD_MS).toBeLessThanOrEqual(60_000);
  });
});

describe('leaderboard screen reload (#1414)', () => {
  it('reloads the board in the background every 30 s while open (AC-1)', () => {
    const s = screen();
    s.handle.show('direct');
    expect(LEADERBOARD_RELOAD_MS).toBe(30_000);
    vi.advanceTimersByTime(LEADERBOARD_RELOAD_MS - 1);
    expect(s.background()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(s.background()).toBe(1);
    vi.advanceTimersByTime(LEADERBOARD_RELOAD_MS);
    expect(s.background()).toBe(2);
  });
  it('runs no reload while the screen is closed (AC-2)', () => {
    const s = screen();
    vi.advanceTimersByTime(3 * LEADERBOARD_RELOAD_MS);
    s.handle.show('direct');
    s.close();
    vi.advanceTimersByTime(3 * LEADERBOARD_RELOAD_MS);
    expect(s.background()).toBe(0);
  });
  it('runs no reload while the page is hidden and reloads once when it shows again (AC-2)', () => {
    const s = screen();
    s.handle.show('direct');
    s.setPageHidden(true);
    vi.advanceTimersByTime(3 * LEADERBOARD_RELOAD_MS);
    expect(s.background()).toBe(0);
    s.setPageHidden(false);
    expect(s.background()).toBe(1);
    vi.advanceTimersByTime(LEADERBOARD_RELOAD_MS - 1);
    expect(s.background()).toBe(1);
  });
  it('a page that shows again with the screen closed reloads nothing (AC-2)', () => {
    const s = screen();
    s.handle.show('direct');
    s.close();
    s.setPageHidden(true);
    s.setPageHidden(false);
    vi.advanceTimersByTime(3 * LEADERBOARD_RELOAD_MS);
    expect(s.background()).toBe(0);
  });
  it('runs no reload while the menu is closed and goes on when it opens again on the screen (AC-2)', () => {
    const s = screen();
    s.handle.show('direct');
    s.setMenuClosed(true);
    vi.advanceTimersByTime(3 * LEADERBOARD_RELOAD_MS);
    expect(s.background()).toBe(0);
    s.setMenuClosed(false);
    vi.advanceTimersByTime(LEADERBOARD_RELOAD_MS);
    expect(s.background()).toBe(1);
  });
  it('a failed Hide-me save rebuilds the switch, so it shows the saved state again', async () => {
    let onChange: ((v: boolean) => void) | undefined;
    vi.mocked(toggleSwitch).mockImplementation((_el, _checked, fn) => { onChange = fn; return {} as HTMLButtonElement; });
    const board = { view: () => ({ status: 'ready', hidden: false, saving: false }), setHidden: vi.fn(() => Promise.reject(new Error('500'))) } as unknown as LeaderboardPorts['board'];
    const s = screen(board);
    s.handle.show('direct');
    const built = vi.mocked(toggleSwitch).mock.calls.length;
    onChange?.(true);
    await vi.waitFor(() => expect(vi.mocked(toggleSwitch).mock.calls.length).toBeGreaterThan(built));
    expect(vi.mocked(toggleSwitch).mock.lastCall?.[1]).toBe(false);
  });
  it('a re-render with the same board entry keeps the Hide-me switch node, so its focus stays (AC-4)', () => {
    const board = { view: () => ({ status: 'ready', hidden: false, saving: false }), setHidden: vi.fn() } as unknown as LeaderboardPorts['board'];
    const s = screen(board);
    s.handle.show('direct');
    const built = vi.mocked(toggleSwitch).mock.calls.length;
    s.handle.render(); s.handle.render();
    expect(vi.mocked(toggleSwitch).mock.calls.length).toBe(built);
  });
});
