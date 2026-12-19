import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubDocument } from './fake-dom';

interface FakeEl {
  hidden: boolean; className: string; title: string; innerHTML: string; type: string; dataset: Record<string, string>; gone?: boolean;
  classList: { contains(c: string): boolean; add(c: string): void; remove(c: string): void; toggle(c: string, on?: boolean): void };
  setAttribute(): void; addEventListener(): void; focus(): void; append(child: FakeEl): void; remove(): void; querySelector(): null; contains(other: unknown): boolean;
}
/** Tiny element double: just what mountQueue touches. */
function el(): FakeEl {
  const classes = new Set<string>();
  return {
    hidden: false, className: '', title: '', innerHTML: '', type: '', dataset: {},
    classList: {
      contains: c => classes.has(c), add: c => { classes.add(c); }, remove: c => { classes.delete(c); },
      toggle: (c, on) => { if (on ?? !classes.has(c)) classes.add(c); else classes.delete(c); },
    },
    setAttribute() {}, addEventListener() {}, focus() {}, append() {}, remove() {}, querySelector: () => null, contains: () => false,
  };
}

describe('toast timer holds', () => {
  let nodes: Record<string, FakeEl>, shownTitles: () => string[];
  async function load() {
    vi.resetModules();
    const root = el(), items: FakeEl[] = [];
    root.append = child => { items.push(child); };
    nodes = { toast: root };
    shownTitles = () => items.filter(i => !i.gone).map(i => i.dataset.title);
    stubDocument({
      getElementById: (id: string) => nodes[id] ?? null, activeElement: null,
      createElement: () => { const n = el(); n.remove = () => { n.gone = true; }; return n; },
    });
    vi.stubGlobal('HTMLElement', class {});
    vi.stubGlobal('HTMLDialogElement', class {});
    vi.stubGlobal('MutationObserver', class { observe() {} });
    return import('../../../src/ui/components/toast');
  }
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('closes a screen toast as soon as its screen is no longer shown (#2160)', async () => {
    const { screenToast } = await load();
    const observers: (() => void)[] = [];
    vi.stubGlobal('MutationObserver', class { constructor(fn: () => void) { observers.push(fn); } observe() {} disconnect() {} });
    let left = false;
    const screen = { closest: () => left ? {} : null, parentElement: null } as unknown as HTMLElement;
    screenToast('welcome', screen);
    expect(shownTitles()).toEqual(['welcome']);
    for (const fn of observers) fn();   // a change that keeps the screen shown
    expect(shownTitles()).toEqual(['welcome']);
    left = true;
    for (const fn of observers) fn();
    expect(shownTitles()).toEqual([]);
  });

  it('keeps a popup past its reading time while any of two holds is outstanding', async () => {
    const { toast, holdToastTimers, TOAST_DURATION_MS } = await load();
    toast('held');
    const a = holdToastTimers(), b = holdToastTimers();
    vi.advanceTimersByTime(TOAST_DURATION_MS * 2);
    expect(shownTitles()).toEqual(['held']);
    a(); vi.advanceTimersByTime(TOAST_DURATION_MS * 2);
    expect(shownTitles()).toEqual(['held']);
    b(); vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    expect(shownTitles()).toEqual(['held']);
    vi.advanceTimersByTime(1);
    expect(shownTitles()).toEqual([]);
  });

  it('counts a second release of one handle once', async () => {
    const { toast, holdToastTimers, TOAST_DURATION_MS } = await load();
    toast('held');
    const a = holdToastTimers(), b = holdToastTimers();
    a(); a();   // the repeat must not release b's hold
    vi.advanceTimersByTime(TOAST_DURATION_MS * 2);
    expect(shownTitles()).toEqual(['held']);
    b(); vi.advanceTimersByTime(TOAST_DURATION_MS);
    expect(shownTitles()).toEqual([]);
  });

  it('keeps the queue paused when a hold is released during the court pause', async () => {
    const { toast, holdToastTimers, TOAST_DURATION_MS } = await load();
    const menu = el(); menu.hidden = true; nodes.menu = menu;   // hidden menu, no overlay: the court is active
    const release = holdToastTimers();
    toast('after court');
    release();
    vi.advanceTimersByTime(TOAST_DURATION_MS * 2);
    expect(shownTitles()).toEqual([]);   // still deferred: the court, not the hold, owns the pause
    menu.hidden = false;   // back in a menu
    const again = holdToastTimers(); again();
    expect(shownTitles()).toEqual(['after court']);
    vi.advanceTimersByTime(TOAST_DURATION_MS);
    expect(shownTitles()).toEqual([]);
  });

  it('hides the root until every presentation owner releases, counting each handle once', async () => {
    const { toast, holdToastPresentation, TOAST_DURATION_MS } = await load();
    toast('already visible');
    const a = holdToastPresentation(), b = holdToastPresentation();
    expect(nodes.toast.hidden).toBe(true);
    a(); a();
    vi.advanceTimersByTime(TOAST_DURATION_MS * 2);
    expect(nodes.toast.hidden).toBe(true);
    expect(shownTitles()).toEqual(['already visible']);
    b();
    expect(nodes.toast.hidden).toBe(false);
    vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    expect(shownTitles()).toEqual(['already visible']);
    vi.advanceTimersByTime(1);
    expect(shownTitles()).toEqual([]);
  });

  it('defers new messages and preserves visible and queued messages beyond their duration', async () => {
    const { toast, holdToastPresentation, TOAST_DURATION_MS } = await load();
    const initial = holdToastPresentation();
    toast('first');
    vi.advanceTimersByTime(TOAST_DURATION_MS * 2);
    expect(shownTitles()).toEqual([]);
    initial();
    toast('second'); toast('third'); toast('waiting');
    vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    const release = holdToastPresentation();
    toast('also waiting');
    vi.advanceTimersByTime(TOAST_DURATION_MS * 3);
    expect(nodes.toast.hidden).toBe(true);
    expect(shownTitles()).toEqual(['first', 'second', 'third']);
    release();
    vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    expect(shownTitles()).toEqual(['first', 'second', 'third']);
    vi.advanceTimersByTime(1);
    expect(shownTitles()).toEqual(['waiting', 'also waiting']);
    vi.advanceTimersByTime(TOAST_DURATION_MS);
    expect(shownTitles()).toEqual([]);
  });

  it.each(['timer', 'presentation'] as const)('keeps the remaining hold when %s releases first', async first => {
    const { toast, holdToastTimers, holdToastPresentation, TOAST_DURATION_MS } = await load();
    toast('held');
    const timer = holdToastTimers(), presentation = holdToastPresentation();
    const releaseFirst = first === 'timer' ? timer : presentation;
    const releaseLast = first === 'timer' ? presentation : timer;
    releaseFirst(); releaseFirst();
    expect(nodes.toast.hidden).toBe(first === 'timer');
    vi.advanceTimersByTime(TOAST_DURATION_MS * 2);
    expect(shownTitles()).toEqual(['held']);
    toast('queued');
    expect(shownTitles()).toEqual(['held']);
    releaseLast();
    expect(nodes.toast.hidden).toBe(false);
    expect(shownTitles()).toEqual(['held', 'queued']);
    vi.advanceTimersByTime(TOAST_DURATION_MS);
    expect(shownTitles()).toEqual([]);
  });
});
