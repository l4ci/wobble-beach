import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountLeaderboard, type LeaderboardPorts } from '../../../src/ui/screens/leaderboard';
import type { LeaderboardScreenState } from '../../../src/ui/contracts/leaderboard';
import { visibilityChoice } from '../../../src/ui/components/visibility-choice';
import { stubDocument } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/visibility-choice', () => ({ visibilityChoice: vi.fn() }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: vi.fn() }));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

/** A minimal fake DOM: every id resolves to one recorded node; a closed menu hides every node's ancestor. */
function fakeDom() {
  const menu = { closed: false };
  const node = () => {
    const listeners = new Map<string, () => void>();
    return { hidden: true, textContent: '', innerHTML: '', addEventListener: (event: string, fn: () => void) => { listeners.set(event, fn); },
      fire: (event: string) => listeners.get(event)?.(), querySelector: () => null, setAttribute() {}, removeAttribute() {}, append() {},
      closest: (sel: string) => (sel === '.hidden' && menu.closed ? {} : null) };
  };
  const nodes = new Map<string, ReturnType<typeof node>>();
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; };
  stubDocument({ hidden: false, getElementById: get, createElement: node });
  const setMenuClosed = (closed: boolean) => { menu.closed = closed; };
  return { get, setMenuClosed, root: { insertAdjacentHTML() {} } as unknown as HTMLElement };
}

function screen(board?: LeaderboardPorts['board'], view: unknown = { status: 'ready', reply: { top: [], me: { state: 'unrated' }, asOf: 1, activeDays: 30, regional: [] } }) {
  const dom = fakeDom();
  const refresh = vi.fn(async (_opts?: { background?: boolean }) => {});
  const open = vi.fn((_state: () => LeaderboardScreenState) => {}), svcClose = vi.fn(), left = vi.fn();
  const ctx = {
    router: { show: (id: string) => { dom.get(id).hidden = false; } },
    leaderboard: { view: () => view, refresh, open, close: svcClose, scope: () => 'global', select: () => {} },
    ...(board ? { board } : {}),
  } as unknown as LeaderboardPorts;
  const handle = mountLeaderboard(dom.root, ctx, left);
  /** The router hides the screen (any way out, not only Back). */
  const close = () => { dom.get('m-leaderboard').hidden = true; };
  const back = () => { dom.get('lb-back').fire('click'); };
  return { ...dom, handle, refresh, open, svcClose, left, close, back };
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
  it('#2322 a guest gets the rules tip, never the Hide-me row', () => {
    const s = screen({ view: () => ({ status: 'ready', visibility: 'public', saving: false }) } as unknown as LeaderboardPorts['board'],
      { status: 'ready', reply: { top: [], me: { state: 'guest' }, asOf: 1, activeDays: 30, regional: [] } });
    s.handle.show();
    expect(s.get('lb-rulesrow').hidden).toBe(false);
    expect(s.get('lb-visrow').hidden).toBe(true);
  });
  it('#2313 the scope tabs hold their row while the board loads', () => {
    const s = screen(undefined, { status: 'loading', reply: null });
    s.handle.show();
    expect(s.get('lb-scopes').hidden).toBe(false);
  });
  it('#1699 the rules tip shows for a signed-in player without a board entry, the Hide-me row does not', () => {
    const s = screen();
    s.handle.show();
    expect(s.get('lb-rulesrow').hidden).toBe(false);
    expect(s.get('lb-visrow').hidden).toBe(true);
  });
  it('Back closes the reload through the service before it leaves (AC-3)', () => {
    const s = screen();
    s.handle.show('direct');
    s.back();
    expect(s.svcClose).toHaveBeenCalledTimes(1);
    expect(s.left).toHaveBeenCalledTimes(1);
  });
  it('a failed visibility save rebuilds the chips, so they show the saved state again', async () => {
    let onPick: ((v: 'public' | 'private') => void) | undefined;
    vi.mocked(visibilityChoice).mockImplementation((_el, _value, fn) => { onPick = fn; });
    const board = { view: () => ({ status: 'ready', visibility: 'public', saving: false }), setVisibility: vi.fn(() => Promise.reject(new Error('500'))) } as unknown as LeaderboardPorts['board'];
    const s = screen(board);
    s.handle.show('direct');
    const built = vi.mocked(visibilityChoice).mock.calls.length;
    onPick?.('private');
    await vi.waitFor(() => expect(vi.mocked(visibilityChoice).mock.calls.length).toBeGreaterThan(built));
    expect(vi.mocked(visibilityChoice).mock.lastCall?.[1]).toBe('public');
  });
  it('a re-render with the same board entry keeps the visibility chips, so their focus stays (AC-4)', () => {
    const board = { view: () => ({ status: 'ready', visibility: 'public', saving: false }), setVisibility: vi.fn() } as unknown as LeaderboardPorts['board'];
    const s = screen(board);
    s.handle.show('direct');
    const built = vi.mocked(visibilityChoice).mock.calls.length;
    s.handle.render(); s.handle.render();
    expect(vi.mocked(visibilityChoice).mock.calls.length).toBe(built);
  });
});
