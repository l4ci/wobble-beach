// The wobbles of the list rows (#3258): drawn only in view, kept over a reload, plain while parts are missing, tried again after a
// failed load, and no longer watched once the rows or the screen are gone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountLeaderboard, ROW_LOOK_RETRY_MS, type LeaderboardPorts } from '../../../src/ui/screens/leaderboard';
import { loadProfileParts, paintProfileWobble } from '../../../src/render/skins/item-image';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/beach-picture', async original => ({ ...await original<typeof import('../../../src/ui/components/beach-picture')>(), paintBeachPictures: vi.fn(() => null) }));
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: vi.fn() }));
vi.mock('../../../src/render/skins/item-image', async original => ({ ...await original<typeof import('../../../src/render/skins/item-image')>(), paintProfileWobble: vi.fn(), loadProfileParts: vi.fn() }));

interface Canvas { dataset: Record<string, string>; replaceWith(old: Canvas): void }
class Observer {
  static all: Observer[] = [];
  readonly watched = new Set<Canvas>();
  constructor(private readonly callback: (entries: { isIntersecting: boolean; target: Canvas }[]) => void) { Observer.all.push(this); }
  observe(c: Canvas): void { this.watched.add(c); }
  unobserve(c: Canvas): void { this.watched.delete(c); }
  disconnect(): void { this.watched.clear(); }
  see(...targets: Canvas[]): void { this.callback(targets.map(target => ({ isIntersecting: true, target }))); }
}
const parts = { loaded: true };
beforeEach(() => {
  vi.useFakeTimers(); Observer.all = []; parts.loaded = true;
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.mocked(paintProfileWobble).mockImplementation(() => parts.loaded);
  vi.mocked(loadProfileParts).mockImplementation(async () => { parts.loaded = true; });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

function screen() {
  /** The row canvases of the markup the body holds: a new list for new markup. */
  let html = '', list: Canvas[] = [];
  const canvases = (markup: string): Canvas[] => {
    if (markup !== html) {
      html = markup;
      list = [...markup.matchAll(/data-look="([^"]*)"/g)].map((m, i) => {
        const canvas: Canvas = { dataset: { look: m[1]!.replaceAll('&quot;', '"') }, replaceWith: old => { list[i] = old; } };
        return canvas;
      });
    }
    return list;
  };
  const dom = fakeDom({
    hidden: true, document: { hidden: false },
    extend: id => (id === 'lb-body' ? { querySelectorAll(this: { innerHTML: string }, sel: string) { return sel === 'canvas.fr-look' ? [...canvases(this.innerHTML)] : []; } } : {}),
  });
  const rows = (rating: number) => Array.from({ length: 6 }, (_, i) => ({ rank: i + 1, name: `p${i}`, country: 'DE', rating: rating - i, games: 20, provisional: false, you: false,
    look: { skin: 'bumps', parts: [], color: i === 3 ? 'Blau' : i === 4 ? 'Rot' : 'Lila' } }));
  const board = { rating: 1600 }, features = { skins: true }, shown: ((id: string) => void)[] = [];
  const view = () => ({ status: 'ready', reply: { top: rows(board.rating), me: { state: 'unrated' }, asOf: 1, activeDays: 30, regional: [] } });
  const handle = mountLeaderboard(dom.root, {
    router: { show: (id: string) => { dom.get(id).hidden = false; shown.forEach(fn => fn(id)); }, onShown: (fn: (id: string) => void) => { shown.push(fn); } },
    cloud: { leaderboard: { view, refresh: vi.fn(), open: vi.fn(), close: vi.fn(), scope: () => 'global', select: vi.fn(), mode: () => 'classic' },
      board: { view: () => ({ visibility: 'public', boardProfileId: null }) }, account: { open: vi.fn(), ready: true, view: { enabled: true, session: null } } },
    session: { profile: null, profiles: [] }, query: { features, phase: 'menu', online: { reach: 'ok', conn: { phase: 'idle' } } },
    actions: { online: { ranked: vi.fn() } }, screens: { onlineStatus: { open: vi.fn() }, modeSelect: {} },
  } as unknown as LeaderboardPorts, vi.fn());
  handle.show();
  const leave = (): void => { shown.forEach(fn => fn('m-player')); };
  const now = (): Canvas[] => canvases(dom.get('lb-body').innerHTML);
  return { handle, board, features, leave, now, watch: () => Observer.all.at(-1)! };
}
const ready = (list: Canvas[]) => list.map(c => c.dataset.ready === '');

describe('the wobbles of the list rows (#3258)', () => {
  it('draws a row only when it comes into view', () => {
    const s = screen(), [first] = s.now();
    expect(s.watch().watched.size).toBe(3);
    expect(paintProfileWobble).not.toHaveBeenCalled();
    s.watch().see(first!);
    expect(paintProfileWobble).toHaveBeenCalledTimes(1);
    expect(ready(s.now())).toEqual([true, false, false]);
    expect(s.watch().watched.size).toBe(2);
  });
  it('paints without colour effects in Purist mode, and again when the mode changes', () => {
    const s = screen();
    s.features.skins = false; s.handle.render();
    s.watch().see(s.now()[0]!);
    expect(vi.mocked(paintProfileWobble).mock.calls[0]![2]).toBe(false);
    s.features.skins = true; s.handle.render();
    s.watch().see(s.now()[0]!);
    expect(vi.mocked(paintProfileWobble).mock.calls[1]![2]).toBe(true);
  });
  it('keeps the drawn wobbles over a reload and ends the watch on the old rows', () => {
    const s = screen(), [first, second] = s.now(), old = s.watch();
    old.see(first!, second!);
    s.board.rating = 1700; s.handle.render();
    expect(s.now().slice(0, 2)).toEqual([first, second]);
    expect(ready(s.now())).toEqual([true, true, false]);
    expect(old.watched.size).toBe(0);
    expect(s.watch()).not.toBe(old);
    expect(s.watch().watched.size).toBe(1);
  });
  it('ends the watch when the screen is left, and watches the rest again on the next render', () => {
    const s = screen(), old = s.watch();
    old.see(s.now()[0]!);
    s.leave();
    expect(old.watched.size).toBe(0);
    s.handle.show();
    expect(s.watch()).not.toBe(old);
    expect(s.watch().watched.size).toBe(2);
  });
  it('draws again once the parts are loaded', async () => {
    const s = screen(), [first] = s.now();
    parts.loaded = false;
    s.watch().see(first!);
    expect(first!.dataset.ready).toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(paintProfileWobble).toHaveBeenCalledTimes(2);
    expect(first!.dataset.ready).toBe('');
  });
  it('tries a failed load again after a while, not at once', async () => {
    const s = screen(), [first] = s.now();
    parts.loaded = false;
    vi.mocked(loadProfileParts).mockRejectedValueOnce(new Error('offline'));
    s.watch().see(first!);
    await vi.advanceTimersByTimeAsync(ROW_LOOK_RETRY_MS - 1);
    expect(s.watch().watched.has(first!)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.watch().watched.has(first!)).toBe(true);
    s.watch().see(first!);
    await vi.advanceTimersByTimeAsync(0);
    expect(first!.dataset.ready).toBe('');
  });
  it('tries nothing again after the screen was left', async () => {
    const s = screen(), [first] = s.now(), old = s.watch();
    parts.loaded = false;
    vi.mocked(loadProfileParts).mockRejectedValueOnce(new Error('offline'));
    old.see(first!);
    await vi.advanceTimersByTimeAsync(0);
    s.leave();
    await vi.advanceTimersByTimeAsync(ROW_LOOK_RETRY_MS);
    expect(old.watched.size).toBe(0);
  });
});
