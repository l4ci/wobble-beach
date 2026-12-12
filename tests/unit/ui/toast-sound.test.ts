import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Tiny element double: just what mountQueue touches. */
function el() {
  const classes = new Set<string>();
  return {
    hidden: false, className: '', title: '', innerHTML: '', type: '', dataset: {} as Record<string, string>,
    classList: {
      contains: (c: string) => classes.has(c), add: (c: string) => { classes.add(c); }, remove: (c: string) => { classes.delete(c); },
      toggle: (c: string, on?: boolean) => { if (on ?? !classes.has(c)) classes.add(c); else classes.delete(c); },
    },
    setAttribute() {}, addEventListener() {}, focus() {}, append() {}, remove() {}, querySelector: () => null,
  };
}

/** The warning sound belongs to a new toast, not to each repaint of a merged one (#2299 after #2349). */
describe('toast warning sound', () => {
  const uiSound = vi.fn();
  async function load() {
    vi.resetModules();
    vi.doMock('../../../src/audio/ui-sounds', () => ({ uiSound }));
    const root = el();
    vi.stubGlobal('document', { getElementById: (id: string) => id === 'toast' ? root : null, activeElement: null, createElement: () => el() });
    vi.stubGlobal('HTMLElement', class {});
    vi.stubGlobal('HTMLDialogElement', class {});
    vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
    return import('../../../src/ui/components/toast');
  }
  beforeEach(() => { vi.useFakeTimers(); uiSound.mockClear(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.doUnmock('../../../src/audio/ui-sounds'); });

  it('plays once per new warning toast, not once per merged update of it', async () => {
    const { toast, refreshToasts } = await load();
    toast({ notice: 'mark:warning', title: 'Not enough gold', sub: '' });
    toast({ notice: 'mark:warning', title: 'Not enough gold', sub: '' });   // merges into the visible toast: "×2"
    toast({ notice: 'mark:warning', title: 'Not enough gold', sub: '' });
    refreshToasts();
    expect(uiSound.mock.calls).toEqual([['error']]);
    toast({ notice: 'mark:warning', title: 'Offline', sub: '' });   // a new toast of another kind
    expect(uiSound.mock.calls).toEqual([['error'], ['error']]);
  });

  it('a merged gain toast stays silent', async () => {
    const { toast } = await load();
    toast({ gain: 'achievement:people', title: '+5', sub: '', merge: { kind: 'gold', amount: 5, title: n => `+${n}` } });
    toast({ gain: 'achievement:people', title: '+5', sub: '', merge: { kind: 'gold', amount: 5, title: n => `+${n}` } });
    expect(uiSound).not.toHaveBeenCalled();
  });
});
