import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeEl {
  hidden: boolean; className: string; title: string; innerHTML: string; type: string; dataset: Record<string, string>; gone?: boolean;
  classList: { contains(c: string): boolean; add(c: string): void; remove(c: string): void; toggle(c: string, on?: boolean): void };
  setAttribute(): void; addEventListener(): void; focus(): void; append(child: FakeEl): void; remove(): void; querySelector(): null;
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
    setAttribute() {}, addEventListener() {}, focus() {}, append() {}, remove() {}, querySelector: () => null,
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
    vi.stubGlobal('document', {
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
});
