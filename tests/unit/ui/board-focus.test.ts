import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBoardFocus } from '../../../src/ui/board-focus';
import { stubDocument } from './fake-dom';

// #2783: the keyboard rule of both result boards at its one seam. The browser specs (`game-over-focus`, `t4` online end) check each board's wiring.
afterEach(() => vi.unstubAllGlobals());

type Key = { key: string; shiftKey?: boolean };

/** A page with a board of two footer buttons and one body button (first in the DOM), a toolbar of two and an opener outside. */
function page(order: string[] = ['.board-foot button', '.board-body button']) {
  const listeners: Record<string, ((e: never) => void)[]> = {};
  const scrolled: boolean[] = [];
  const body = { id: 'body' };
  const button = (id: string) => {
    const b = {
      id, disabled: false, hidden: false, inert: false, boxed: true, isConnected: true,
      closest: () => b.hidden || b.inert ? b : null,
      getClientRects: () => b.boxed ? [{}] : [],
      focus: (o?: FocusOptions) => { scrolled.push(!o?.preventScroll); doc.activeElement = b; },
      blur: () => { doc.activeElement = body; },
    };
    return b;
  };
  const friend = button('friend'), again = button('again'), leave = button('leave');
  const gear = button('gear'), menu = button('menu'), opener = button('opener');
  const lists: Record<string, unknown[]> = { button: [friend, again, leave], '.board-foot button': [again, leave], '.board-body button': [friend], '#app-controls button': [menu, gear] };
  const layer = { open: false };
  const doc = stubDocument({
    activeElement: body as unknown, body, documentElement: { id: 'html' },
    addEventListener: (type: string, fn: (e: never) => void) => { (listeners[type] ??= []).push(fn); },
    querySelector: () => layer.open ? {} : null,
    querySelectorAll: (sel: string) => lists[sel] ?? [],
  });
  const el = { hidden: true, contains: (n: unknown) => [friend, again, leave].includes(n as never), querySelectorAll: (sel: string) => lists[sel] ?? [] };
  const focus = createBoardFocus(el as unknown as HTMLElement, ...order);
  const fire = (type: string, e: object) => { for (const fn of listeners[type] ?? []) fn(e as never); };
  /** Presses a key; true when the board took it from the browser. */
  const press = (e: Key): boolean => { const preventDefault = vi.fn(); fire('keydown', { shiftKey: false, ...e, preventDefault }); return preventDefault.mock.calls.length > 0; };
  return {
    el, friend, again, leave, gear, menu, opener, body, layer, scrolled, doc, press,
    tap: () => fire('pointerdown', {}),
    /** One frame of the screen: `draw` stands for its button updates between the two calls. */
    frame: (visible: boolean, draw?: () => void) => { const shown = focus.show(visible); if (shown) { draw?.(); focus.settle(); } return shown; },
    at: () => (doc.activeElement as { id: string }).id,
    tabs: (n: number, shiftKey = false) => Array.from({ length: n }, () => { press({ key: 'Tab', shiftKey }); return (doc.activeElement as { id: string }).id; }),
  };
}

describe('opening', () => {
  it('shows and hides the board', () => {
    const p = page();
    expect(p.frame(true)).toBe(true); expect(p.el.hidden).toBe(false);
    expect(p.frame(false)).toBe(false); expect(p.el.hidden).toBe(true);
  });
  it('focuses the first action after a key press, without scrolling, and only once', () => {
    const p = page();
    p.press({ key: 'Shift' }); p.frame(true);
    expect(p.at()).toBe('again');
    expect(p.scrolled).toEqual([false]);
    p.leave.focus({ preventScroll: true }); p.frame(true);
    expect(p.at()).toBe('leave');
  });
  it('focuses a button the screen draws in the opening frame', () => {
    const p = page(); p.again.hidden = true;
    p.press({ key: 'Shift' }); p.frame(true, () => { p.again.hidden = false; });
    expect(p.at()).toBe('again');
  });
  it('leaves the focus alone without a key press, or when a pointer press came last', () => {
    const p = page();
    p.frame(true); expect(p.at()).toBe('body');
    p.frame(false);
    p.press({ key: 'Shift' }); p.tap(); p.frame(true);
    expect(p.at()).toBe('body');
  });
});

describe('the Tab ring', () => {
  it('runs the actions in the given order, then the toolbar, both ways', () => {
    const p = page(); p.frame(true);
    expect(p.tabs(6)).toEqual(['again', 'leave', 'friend', 'menu', 'gear', 'again']);
    expect(p.tabs(2, true)).toEqual(['gear', 'menu']);
    expect(p.scrolled).not.toContain(true);
  });
  it('takes DOM order from a single selector', () => {
    const p = page(['button']); p.frame(true);
    expect(p.tabs(3)).toEqual(['friend', 'again', 'leave']);
  });
  it('enters at the end with Shift+Tab from the page', () => {
    const p = page(); p.frame(true);
    expect(p.tabs(1, true)).toEqual(['gear']);
  });
  it('skips disabled, hidden, inert and boxless buttons', () => {
    const p = page(); p.frame(true);
    p.again.disabled = true; p.leave.hidden = true; p.menu.inert = true; p.gear.boxed = false;
    expect(p.tabs(2)).toEqual(['friend', 'friend']);
  });
  it("keeps the browser's own Tab while hidden, under a layer and with the focus elsewhere", () => {
    const p = page();
    expect(p.press({ key: 'Tab' })).toBe(false);
    p.frame(true);
    p.layer.open = true; expect(p.press({ key: 'Tab' })).toBe(false);
    p.layer.open = false; p.opener.focus(); expect(p.press({ key: 'Tab' })).toBe(false);
    expect(p.at()).toBe('opener');
    p.again.focus(); expect(p.press({ key: 'Enter' })).toBe(false);
    expect(p.press({ key: 'Tab' })).toBe(true);
  });
});

describe('hand-over', () => {
  for (const gone of ['disabled', 'hidden'] as const) it(`a focused action that turns ${gone} hands the focus to the first action`, () => {
    const p = page(); p.frame(true); p.again.focus();
    p.frame(true, () => { p.again[gone] = true; });
    expect(p.at()).toBe('leave');
  });
  it('a focused action the screen removes hands the focus on, a focus outside stays', () => {
    const p = page(); p.frame(true); p.leave.focus();
    p.frame(true, () => { p.doc.activeElement = p.body; });
    expect(p.at()).toBe('again');
    p.opener.focus(); p.frame(true, () => { p.again.disabled = true; });
    expect(p.at()).toBe('opener');
  });
});

describe('closing', () => {
  it('returns a focus inside to the opener without scrolling', () => {
    const p = page(); p.opener.focus({ preventScroll: true }); p.press({ key: 'Shift' }); p.frame(true);
    expect(p.at()).toBe('again');
    p.frame(false);
    expect(p.at()).toBe('opener');
    expect(p.scrolled).not.toContain(true);
  });
  for (const [why, lose] of [['removed', { isConnected: false }], ['hidden', { hidden: true }], ['without a box', { boxed: false }]] as const) it(`drops the focus when the opener is ${why}`, () => {
    const p = page(); p.opener.focus(); p.press({ key: 'Shift' }); p.frame(true);
    Object.assign(p.opener, lose);
    p.frame(false);
    expect(p.at()).toBe('body');
  });
  it('leaves a focus outside the board alone and forgets the old opener', () => {
    const p = page(); p.opener.focus(); p.frame(true); p.gear.focus();
    p.frame(false); expect(p.at()).toBe('gear');
    p.doc.activeElement = p.body; p.press({ key: 'Shift' }); p.frame(true); p.frame(false);
    expect(p.at()).toBe('body');
  });
});

it('is the only ring over the toolbar buttons: no screen keeps its own copy', () => {
  const root = join(import.meta.dirname, '../../../src/ui');
  const owners = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts') && readFileSync(join(root, f), 'utf8').includes('#app-controls button'));
  expect(owners).toEqual(['board-focus.ts']);
});
