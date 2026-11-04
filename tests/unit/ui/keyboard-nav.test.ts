import { afterEach, expect, it, vi } from 'vitest';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';
import { ScreenRouter } from '../../../src/ui/router';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function setup() {
  const doc = { activeElement: null as unknown, getElementById: (id: string): unknown => nodes[id] ?? null };
  const bounds = (left: number, top: number) => ({ left, top, right: left + 44, bottom: top + 44, width: 44, height: 44 });
  const element = (id: string, left: number, top: number) => ({ id, tagName: 'BUTTON', disabled: false,
    closest: () => null, getBoundingClientRect: () => bounds(left, top), click: vi.fn(), scrollIntoView() {},
    focus() { doc.activeElement = this; },
  });
  const primary = element('primary', 200, 200), gear = element('settings-button', 300, 20);
  const view = { id: 'screen', contains: (el: unknown) => el === primary, querySelectorAll: () => [primary] };
  const toolbar = { contains: (el: unknown) => el === gear, querySelectorAll: () => [gear] };
  const nodes: Record<string, unknown> = { screen: view, primary, 'app-controls': toolbar };
  doc.activeElement = gear; vi.stubGlobal('document', doc);
  vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
  const router = new ScreenRouter(); router.register({ id: 'screen', group: 'menu', primary: 'primary' }, { hidden: false });
  let keyboardMode = false;
  const menu = { classList: { contains: () => keyboardMode, add() { keyboardMode = true; } } } as unknown as HTMLElement;
  return { primary, gear, keyboard: createMenuKeyboard(menu, router) };
}

it.each(['Enter', 'Space'])('keeps native %s activation on the shared gear', code => {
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
