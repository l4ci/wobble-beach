import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dismissStack } from '../../../src/ui/dismiss-stack';
import { mountChipTip } from '../../../src/ui/components/help-tip';
import { mountIconTooltip } from '../../../src/ui/components/icon-tooltip';
import { stubDocument } from './fake-dom';

type Listener = (event: unknown) => void;

/** An element double with the members the tip code reads: listeners, attributes, classes, style and a fixed box. */
function fakeElement() {
  const listeners = new Map<string, Listener[]>(), attributes = new Map<string, string>(), classes = new Set<string>();
  const box = { left: 100, top: 300, right: 140, bottom: 340, width: 40, height: 40 };
  const el = {
    id: '', className: '', textContent: '', hidden: false, isConnected: true,
    offsetLeft: 100, offsetTop: 300, offsetWidth: 40, offsetHeight: 40, offsetParent: { clientHeight: 600 },
    parentElement: { classList: { add() {} } },
    style: { setProperty() {} } as Record<string, unknown>, dataset: {} as Record<string, string>,
    classList: { add: (c: string) => { classes.add(c); }, remove: (c: string) => { classes.delete(c); }, contains: (c: string) => classes.has(c) },
    setAttribute: (name: string, value: string) => { attributes.set(name, value); },
    getAttribute: (name: string) => attributes.get(name) ?? null,
    removeAttribute: (name: string) => { attributes.delete(name); },
    addEventListener: (name: string, fn: Listener) => { listeners.set(name, [...(listeners.get(name) ?? []), fn]); },
    removeEventListener() {},
    fire: (name: string, event: object = {}) => { for (const fn of listeners.get(name) ?? []) fn({ stopImmediatePropagation() {}, ...event }); },
    contains: (node: unknown) => node === el,
    closest: () => null,
    after(node: { isConnected: boolean }) { node.isConnected = true; },
    focus() {},
    getBoundingClientRect: () => box,
    getClientRects: () => [box],
  };
  return el;
}

beforeEach(() => {
  stubDocument({
    createElement: () => Object.assign(fakeElement(), { isConnected: false }),
    addEventListener() {}, removeEventListener() {},
    documentElement: {}, body: { append() {} },
  });
  vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 800, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { vi.unstubAllGlobals(); while (dismissStack.back()); });

describe('dismiss layers of tips (#2221)', () => {
  it('opening a second help tip closes the first; Back then closes the second', () => {
    const first = fakeElement(), second = fakeElement();
    mountChipTip(first as unknown as HTMLElement, 'first');
    mountChipTip(second as unknown as HTMLElement, 'second');
    first.fire('click');
    expect(first.getAttribute('aria-expanded')).toBe('true');
    second.fire('click');
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(dismissStack.back()).toBe(true);
    expect(second.getAttribute('aria-expanded')).toBe('false');
    expect(dismissStack.back()).toBe(false);
  });

  it('a help tip whose trigger left the page closes on Back but passes the Back on', () => {
    const chip = fakeElement();
    mountChipTip(chip as unknown as HTMLElement, 'tip');
    chip.fire('click');
    chip.isConnected = false;
    expect(dismissStack.back()).toBe(false);
    expect(chip.getAttribute('aria-expanded')).toBe('false');
  });

  it('a shown icon label hides on Back and never uses the Back up', () => {
    const trigger = fakeElement();
    mountIconTooltip(trigger as unknown as HTMLElement, { text: () => 'Settings' });
    trigger.fire('focus');
    expect(trigger.getAttribute('aria-describedby')).toMatch(/^icon-tooltip-/);
    expect(dismissStack.back()).toBe(false);
    expect(trigger.getAttribute('aria-describedby')).toBeNull();
  });

  it('the icon label sits under a help tip opened after it: Back closes the tip and leaves the screen step to the next Back', () => {
    const icon = fakeElement(), chip = fakeElement();
    mountIconTooltip(icon as unknown as HTMLElement, { text: () => 'Settings' });
    mountChipTip(chip as unknown as HTMLElement, 'tip');
    icon.fire('focus');
    chip.fire('click');
    expect(dismissStack.back()).toBe(true);
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    expect(icon.getAttribute('aria-describedby')).toMatch(/^icon-tooltip-/);
    expect(dismissStack.back()).toBe(false);
    expect(icon.getAttribute('aria-describedby')).toBeNull();
  });
});
