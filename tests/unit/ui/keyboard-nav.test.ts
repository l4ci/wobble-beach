import { afterEach, expect, it, vi } from 'vitest';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';
import { ScreenRouter } from '../../../src/ui/router';
import { stubDocument } from './fake-dom';
import { dismissStack } from '../../../src/ui/dismiss-stack';

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); while (dismissStack.back()); });

function setup(back?: () => void) {
  // Pad confirm, Back and Enter schedule kbRefocus's 30 ms timer. Fake timers keep it inside the test: a real one can fire
  // after afterEach has unstubbed `document` (#2560). afterEach clears whatever is left.
  vi.useFakeTimers();
  const doc = { activeElement: null as unknown, getElementById: (id: string): unknown => nodes[id] ?? null };
  const bounds = (left: number, top: number) => ({ left, top, right: left + 44, bottom: top + 44, width: 44, height: 44 });
  const element = (id: string, left: number, top: number) => ({ id, tagName: 'BUTTON', disabled: false,
    closest: () => null, getAttribute: () => null, getBoundingClientRect: () => bounds(left, top), click: vi.fn(), scrollIntoView() {},
    focus() { doc.activeElement = this; },
  });
  const primary = element('primary', 200, 200), tile = element('tile', 200, 280), gear = element('settings-button', 300, 20);
  const view = { id: 'm-step1', contains: (el: unknown) => el === primary || el === tile, querySelector: () => null, querySelectorAll: vi.fn(() => [primary, tile]) };
  const toolbar = { contains: (el: unknown) => el === gear, querySelectorAll: () => [gear] };
  const nodes: Record<string, unknown> = { 'm-step1': view, primary, 'app-controls': toolbar };
  doc.activeElement = gear; stubDocument(doc);
  vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
  const router = new ScreenRouter(); router.register({ id: 'm-step1', group: 'menu', primary: 'primary' }, { hidden: false });
  let keyboardMode = false;
  const menuState = { hidden: false };
  const menu = { classList: { contains: (c: string) => c === 'hidden' ? menuState.hidden : keyboardMode, add() { keyboardMode = true; }, remove() { keyboardMode = false; } } } as unknown as HTMLElement;
  return { menuState, menu, primary, tile, gear, view, router, nodes, keyboard: createMenuKeyboard(menu, router, back) };
}

it('pad directions share spatial navigation and show the ring until pointer input', () => {
  const t = setup();
  t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(t.primary);
  expect(t.menu.classList.contains('kb')).toBe(true);
  t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(t.tile);
  t.keyboard.noteInput('pointer');
  expect(t.menu.classList.contains('kb')).toBe(false);
});

it('keeps pad navigation inside a shared challenge dialog above the screen', () => {
  const t = setup();
  const dialog = { querySelectorAll: () => [t.tile] };
  Object.assign(t.menu, { querySelector: () => dialog });
  t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(t.tile);
  t.keyboard.menuAction('confirm');
  expect(t.tile.click).toHaveBeenCalledOnce();
  expect(t.primary.click).not.toHaveBeenCalled();
});

it.each(['Enter', 'Space'])('keeps native %s activation on the shared gear', code => {
  vi.useFakeTimers();   // Enter on a button schedules the refocus timer; afterEach clears it
  const t = setup(), preventDefault = vi.fn();
  t.keyboard.menuKey({ code, preventDefault } as unknown as KeyboardEvent);
  expect(t.primary.click).not.toHaveBeenCalled();
  expect(preventDefault).not.toHaveBeenCalled();
});

it('includes the toolbar in spatial navigation in both directions', () => {
  const t = setup();
  t.keyboard.menuKey({ code: 'ArrowDown', preventDefault() {} } as KeyboardEvent);
  expect(document.activeElement).toBe(t.primary);
  t.keyboard.menuKey({ code: 'ArrowUp', preventDefault() {} } as KeyboardEvent);
  expect(document.activeElement).toBe(t.gear);
});

it('preserves restored toolbar focus across delayed keyboard refocus', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.menuKey({ code: 'ArrowDown', preventDefault() {} } as KeyboardEvent);
  t.keyboard.menuKey({ code: 'ArrowUp', preventDefault() {} } as KeyboardEvent);
  t.keyboard.kbRefocus();
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.gear);
});

it('preserves restored tile focus after native Enter stays on the same screen', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.menuKey({ code: 'ArrowDown', preventDefault() {} } as KeyboardEvent);
  t.tile.focus();
  t.keyboard.menuKey({ code: 'Enter', preventDefault() {} } as KeyboardEvent);
  // The native click restores its initiating tile focus.
  t.tile.focus();
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.tile);
});

it('keeps the focus a pad Back placed when the screen stays, as the pause does when it closes a question (#2734)', () => {
  const t = setup(() => t.tile.focus());
  t.keyboard.menuAction('back');
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.tile);
});

it('still focuses the primary for direct keyboard refocus', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.menuKey({ code: 'ArrowDown', preventDefault() {} } as KeyboardEvent);
  t.tile.focus();
  t.keyboard.kbRefocus();
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.primary);
});

it('focuses the new screen primary after native Enter changes screen', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.menuKey({ code: 'ArrowDown', preventDefault() {} } as KeyboardEvent);
  t.tile.focus();
  t.keyboard.menuKey({ code: 'Enter', preventDefault() {} } as KeyboardEvent);
  const next = { id: 'm-sub', querySelector: () => null, querySelectorAll: () => [t.gear] };
  t.nodes['m-sub'] = next;
  t.router.register({ id: 'm-sub', group: 'menu', primary: 'settings-button' }, { hidden: true });
  t.nodes['settings-button'] = t.gear;
  t.router.show('m-sub');
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.gear);
});

it('falls back to the primary when native Enter leaves a disabled control focused', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.menuKey({ code: 'ArrowDown', preventDefault() {} } as KeyboardEvent);
  t.tile.focus();
  t.keyboard.menuKey({ code: 'Enter', preventDefault() {} } as KeyboardEvent);
  t.tile.disabled = true;
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.primary);
});

it('does not move focus after pointer input, and does after other input', () => {
  vi.useFakeTimers();
  const t = setup();
  t.tile.focus();
  t.keyboard.noteInput('pointer');
  t.keyboard.kbRefocus();
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.tile);
  t.keyboard.noteInput('other');
  t.keyboard.kbRefocus();
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.primary);
});

it('does not move focus before any input', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.kbRefocus();
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.gear);
});

it('keeps focus that is already on the new screen when asked to preserve it', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.noteInput('other');
  t.tile.focus();
  t.keyboard.kbRefocus('m-step1');
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.tile);
});

it('a late refocus timer does not act once another screen is showing (#2703)', () => {
  const t = setup();
  const back = { id: 'm-step2', contains: () => false, querySelector: () => null, querySelectorAll: () => [t.tile] };
  t.nodes['m-step2'] = back;
  t.router.register({ id: 'm-step2', group: 'menu', primary: 'primary' }, { hidden: true });
  t.keyboard.noteInput('other');
  t.tile.focus();
  t.keyboard.kbRefocus('m-step1', true);   // the show of m-step1 scheduled it
  t.router.show('m-step2'); // a Back ran before the timer: the new screen placed the focus and owns its own refocus
  t.primary.focus();
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.primary);
});

it('lists links as arrow-navigable items', () => {
  const t = setup();
  t.keyboard.menuKey({ code: 'ArrowDown', preventDefault() {} } as KeyboardEvent);
  expect(t.view.querySelectorAll).toHaveBeenCalledWith(expect.stringContaining('a[href]'));
});

it('lets Enter follow a focused link without refocus', () => {
  vi.useFakeTimers();
  const t = setup();
  const link = { ...t.tile, id: 'link', tagName: 'A' };
  t.view.querySelectorAll.mockReturnValue([t.primary, link] as never);
  t.keyboard.noteInput('other');
  link.focus = function () { (document as unknown as { activeElement: unknown }).activeElement = link; };
  link.focus();
  const preventDefault = vi.fn();
  t.keyboard.menuKey({ code: 'Enter', preventDefault } as unknown as KeyboardEvent);
  vi.advanceTimersByTime(31);
  expect(preventDefault).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(link);
});

it('does not steal focus from the game when the menu closes during the refocus delay', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.noteInput('other');
  t.keyboard.kbRefocus();
  t.menuState.hidden = true;   // e.g. Resume
  (document as unknown as { activeElement: unknown }).activeElement = null;
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBeNull();
});

it('does not steal focus when a pointer takes over during the refocus delay', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.noteInput('other');
  t.keyboard.kbRefocus();
  t.keyboard.noteInput('pointer');
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.gear);
});

type Fake = ReturnType<typeof setup>;
const withDialog = (t: Fake, controls: unknown[]) => { (t.view as { querySelector: unknown }).querySelector = (sel: string) => sel.includes('aria-modal') ? { querySelectorAll: () => controls } : null; };

it('with an open modal dialog only its controls count, the toolbar and the screen behind do not', () => {
  const t = setup(), inside = { id: 'inside', tagName: 'BUTTON', disabled: false, closest: () => null, getAttribute: () => null, getBoundingClientRect: () => ({ left: 0, top: 0, right: 44, bottom: 44, width: 44, height: 44 }), focus() { (document as { activeElement: unknown }).activeElement = this; } };
  withDialog(t, [inside]);
  t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(inside);          // not the primary, not the gear
  t.keyboard.menuAction('right'); t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(inside);          // nothing else to reach
});

it('skips elements under an [inert] ancestor', () => {
  const t = setup();
  (t.tile as { closest: unknown }).closest = (sel: string) => sel.includes('[inert]') ? {} : null;
  t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(t.primary);
  t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(t.primary);       // the inert tile is no candidate
});

it('with no dialog the candidate list is unchanged: screen controls plus toolbar', () => {
  const t = setup();
  t.keyboard.menuAction('down'); t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(t.tile);
  expect(t.view.querySelectorAll).toHaveBeenCalledWith(expect.stringContaining('button'));
});

// #1719: the background-search indicator sits over every menu screen; arrows and the pad reach its Cancel there.
function withQuickBar(t: Fake, hidden: boolean) {
  const cancel = { id: 'oq-cancel', tagName: 'BUTTON', disabled: false, closest: (sel: string) => hidden && sel.includes('[hidden]') ? {} : null, getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 150, top: 80, right: 194, bottom: 124, width: 44, height: 44 }), scrollIntoView() {}, focus() { (document as { activeElement: unknown }).activeElement = this; } };
  t.nodes['online-quick-bar'] = { querySelectorAll: () => [cancel] };
  return cancel;
}

it('reaches the search indicator from the screen with the arrows and the pad', () => {
  const t = setup(), cancel = withQuickBar(t, false);
  t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(t.primary);
  t.keyboard.menuAction('up');
  expect(document.activeElement).toBe(cancel);
});

it('skips a hidden search indicator and keeps it out of an open dialog', () => {
  const t = setup();
  withQuickBar(t, true);
  t.keyboard.menuAction('down'); t.keyboard.menuAction('up');
  expect(document.activeElement).toBe(t.gear);           // the hidden indicator is no candidate
  const inside = { id: 'inside', tagName: 'BUTTON', disabled: false, closest: () => null, getAttribute: () => null, getBoundingClientRect: () => ({ left: 0, top: 0, right: 44, bottom: 44, width: 44, height: 44 }), focus() { (document as { activeElement: unknown }).activeElement = this; } };
  withQuickBar(t, false); withDialog(t, [inside]);
  t.keyboard.menuAction('down'); t.keyboard.menuAction('up');
  expect(document.activeElement).toBe(inside);
});

it('ignores the Enter that commits an IME composition', () => {
  vi.useFakeTimers();
  const t = setup(), preventDefault = vi.fn();
  (document as unknown as { activeElement: unknown }).activeElement = null;   // no focused control: plain Enter would press the primary
  t.keyboard.menuKey({ code: 'Enter', isComposing: true, preventDefault } as unknown as KeyboardEvent);
  expect(t.primary.click).not.toHaveBeenCalled();
  expect(preventDefault).not.toHaveBeenCalled();
  t.keyboard.menuKey({ code: 'Enter', isComposing: false, preventDefault } as unknown as KeyboardEvent);
  expect(t.primary.click).toHaveBeenCalledOnce();
});

it('a held Enter does not press the main button again and again (#3092)', () => {
  const t = setup(), preventDefault = vi.fn();
  (document as unknown as { activeElement: unknown }).activeElement = null;
  t.keyboard.menuKey({ code: 'Enter', repeat: true, preventDefault } as unknown as KeyboardEvent);
  expect(t.primary.click).not.toHaveBeenCalled();
  t.keyboard.menuKey({ code: 'Enter', repeat: false, preventDefault } as unknown as KeyboardEvent);
  expect(t.primary.click).toHaveBeenCalledOnce();
});

it('a held Enter clicks a focused button once: the browser gets no repeat to click again (#3130)', () => {
  const t = setup(), preventDefault = vi.fn();
  Object.assign(t.primary, { tagName: 'BUTTON' });
  (document as unknown as { activeElement: unknown }).activeElement = t.primary;
  t.keyboard.menuKey({ code: 'Enter', repeat: false, preventDefault } as unknown as KeyboardEvent);
  expect(preventDefault, 'the first press stays with the browser').not.toHaveBeenCalled();
  t.keyboard.menuKey({ code: 'Enter', repeat: true, preventDefault } as unknown as KeyboardEvent);
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(t.primary.click).not.toHaveBeenCalled();
});
it('a held Enter in a text field stays with the browser, which makes the new lines (#3096)', () => {
  const t = setup(), preventDefault = vi.fn();
  Object.assign(t.primary, { tagName: 'TEXTAREA' });
  (document as unknown as { activeElement: unknown }).activeElement = t.primary;
  for (const repeat of [false, true, true]) t.keyboard.menuKey({ code: 'Enter', repeat, preventDefault } as unknown as KeyboardEvent);
  expect(preventDefault).not.toHaveBeenCalled();
  expect(t.primary.click).not.toHaveBeenCalled();
});

// #1818: Escape from the career returns to the play screen; the screen change and the Escape action each schedule a refocus.
// The play screen puts the focus back on the career card first; a later refocus keeps a focus that moved onto the visible
// screen after it was scheduled, instead of asking the screen's primary again (its one-shot target is spent by then).
it('keeps a focus that moved onto the visible screen after the refocus was scheduled', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.noteInput('other');
  (document as unknown as { activeElement: unknown }).activeElement = { id: 'career-back' };   // the closing card's control
  t.keyboard.kbRefocus();
  t.tile.focus();   // the screen restores its own return target
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.tile);
});

it('still moves a focus that stayed where it was when the refocus was scheduled', () => {
  vi.useFakeTimers();
  const t = setup();
  t.keyboard.noteInput('other');
  t.tile.focus();
  t.keyboard.kbRefocus();
  vi.advanceTimersByTime(31);
  expect(document.activeElement).toBe(t.primary);
});

it('pad Back closes the top dismiss layer first and goes back only without one (#2221)', () => {
  vi.useFakeTimers();
  const back = vi.fn(), t = setup(back), popup = vi.fn(() => true), tip = vi.fn(() => true);
  dismissStack.push({ close: popup });
  dismissStack.push({ close: tip });
  t.keyboard.menuAction('back');
  expect(tip).toHaveBeenCalledTimes(1);
  expect(popup).not.toHaveBeenCalled();
  expect(back).not.toHaveBeenCalled();
  t.keyboard.menuAction('back');
  expect(popup).toHaveBeenCalledTimes(1);
  expect(back).not.toHaveBeenCalled();
  t.keyboard.menuAction('back');
  expect(back).toHaveBeenCalledTimes(1);
});

it('pad Start closes the top dismiss layer; without one it goes back only from the pause list (#2221)', () => {
  vi.useFakeTimers();
  const back = vi.fn(), t = setup(back), popup = vi.fn(() => true);
  dismissStack.push({ close: popup });
  t.keyboard.menuAction('pause');
  expect(popup).toHaveBeenCalledTimes(1);
  t.keyboard.menuAction('pause');   // m-step1 is not the pause list: nothing
  expect(back).not.toHaveBeenCalled();
});

it('a layer that closed nothing visible passes pad Back on to the screen (#2221)', () => {
  vi.useFakeTimers();
  const back = vi.fn(), t = setup(back), gone = vi.fn(() => false);
  dismissStack.push({ close: gone });
  t.keyboard.menuAction('back');
  expect(gone).toHaveBeenCalledTimes(1);
  expect(back).toHaveBeenCalledTimes(1);
});

// #2934: the wardrobe's category column. Pad and keyboard come back to the chosen category, and nothing below the last button is a target.
it('enters a column of tabs at the chosen one and does not fall out at its end', () => {
  const t = setup(), rect = (left: number, top: number) => ({ left, top, right: left + 44, bottom: top + 44, width: 44, height: 44 });
  const column = { contains: (el: unknown) => (chips as unknown[]).includes(el), querySelector: () => chips[0], getBoundingClientRect: () => ({ ...rect(20, 100), bottom: 250 }) };
  const chip = (top: number) => ({ ...t.tile, closest: (q: string) => q.includes('vertical') ? column : null, getBoundingClientRect: () => rect(20, top), focus() { (document as { activeElement: unknown }).activeElement = this; } });
  const chips = [chip(100), chip(150), chip(200)], low = { ...t.tile, getBoundingClientRect: () => rect(200, 600), focus: t.tile.focus };
  t.view.querySelectorAll.mockReturnValue([...chips, t.primary, low] as never);
  t.primary.focus();
  t.keyboard.menuAction('left');
  expect(document.activeElement, 'left from the item beside the third button').toBe(chips[0]);
  t.keyboard.menuAction('down'); t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(chips[2]);
  t.keyboard.menuAction('down');
  expect(document.activeElement).toBe(chips[2]);
  t.keyboard.menuAction('right');
  expect(document.activeElement).toBe(t.primary);
});

it('stays with the items beside a column of tabs on a press up or down', () => {
  const t = setup(), rect = (left: number, top: number) => ({ left, top, right: left + 44, bottom: top + 44, width: 44, height: 44 });
  const column = { contains: () => false, querySelector: () => low, getBoundingClientRect: () => ({ ...rect(20, 100), bottom: 400 }) };
  const put = (left: number, top: number, inColumn = false) => ({ ...t.tile, closest: (q: string) => inColumn && q.includes('vertical') ? column : null, getBoundingClientRect: () => rect(left, top), focus() { (document as { activeElement: unknown }).activeElement = this; } });
  const low = put(20, 300, true), high = put(20, 100, true), item = put(100, 200), head = put(100, 20);
  t.view.querySelectorAll.mockReturnValue([head, high, low, item] as never);
  item.focus();
  t.keyboard.menuAction('down');
  expect(document.activeElement, 'the last item: nothing below it').toBe(item);
  t.keyboard.menuAction('up');
  expect(document.activeElement, 'past the column to the controls above').toBe(head);
  t.keyboard.menuAction('down');
  expect(document.activeElement).not.toBe(head);
});

it('reaches a text field with the arrows and the pad, like the other controls (#3096)', () => {
  const t = setup();
  t.primary.focus(); t.keyboard.menuAction('down');
  expect(t.view.querySelectorAll).toHaveBeenCalledWith(expect.stringMatching(/\btextarea\b/));
});
