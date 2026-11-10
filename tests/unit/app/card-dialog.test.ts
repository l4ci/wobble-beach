import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachCardDialog } from '../../../src/app/card-dialog';

function setup() {
  const classes = new Set<string>();
  let cardVisible = false;
  let click: (e: unknown) => void = () => {};
  let notify: () => void = () => {};
  const menu = {
    classList: { contains: (n: string) => classes.has(n) },
    addEventListener: (_t: string, fn: (e: unknown) => void) => { click = fn; },
    removeEventListener: () => {},
  } as unknown as HTMLElement;
  const cardwrap = { contains: () => false, querySelector: () => (cardVisible ? {} : null) } as unknown as HTMLElement;
  const behind = ['wrap', 'help'].map(() => { const a = new Map<string, string>(); return { a, setAttribute: (k: string, v: string) => a.set(k, v), removeAttribute: (k: string) => a.delete(k) }; });
  const opener = { isConnected: true, getClientRects: () => [1], focus: vi.fn() };
  const doc = { activeElement: { tagName: 'BODY' } as unknown, body: null as unknown };
  doc.body = doc.activeElement;
  vi.stubGlobal('document', doc);
  vi.stubGlobal('MutationObserver', class { constructor(cb: () => void) { notify = cb; } observe() {} disconnect() {} });
  attachCardDialog(menu, cardwrap, behind as unknown as HTMLElement[]);
  return {
    behind, opener,
    press: () => click({ target: { closest: () => opener } }),
    set: (open: boolean) => { cardVisible = open; notify(); },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('card dialog backdrop and focus return (#839)', () => {
  it('hides the page behind an open card and restores it on close', () => {
    const t = setup();
    expect(t.behind[0].a.has('aria-hidden')).toBe(false);
    t.set(true);
    expect(t.behind.map(b => b.a.get('aria-hidden'))).toEqual(['true', 'true']);
    t.set(false);
    expect(t.behind.map(b => b.a.has('aria-hidden'))).toEqual([false, false]);
  });
  it('returns focus to the control that opened the card', () => {
    const t = setup();
    t.press(); t.set(true); t.set(false);
    expect(t.opener.focus).toHaveBeenCalledOnce();
  });
  it('does nothing when no control opened the card', () => {
    const t = setup();
    t.set(true); t.set(false);
    expect(t.opener.focus).not.toHaveBeenCalled();
  });
});
