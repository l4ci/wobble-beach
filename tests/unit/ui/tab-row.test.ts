import { afterEach, describe, expect, it, vi } from 'vitest';
import { tabRow } from '../../../src/ui/components/tab-row';
import { stubDocument } from './fake-dom';

afterEach(() => vi.unstubAllGlobals());

interface N {
  id: string; className: string; textContent: string; innerHTML: string; type: string; tabIndex: number; focused: boolean; children: N[];
  setAttribute(k: string, v: string): void; attr(k: string): string | undefined;
  addEventListener(e: string, fn: (ev?: unknown) => void): void; fire(e: string, ev?: unknown): void;
  appendChild(c: N): void; focus(): void; closest(selector: string): { parentElement: { scrollTop: number } } | null;
}
function node(): N {
  const listeners = new Map<string, (e?: unknown) => void>();
  const attrs = new Map<string, string>();
  const children: N[] = [];
  return {
    id: '', className: '', textContent: '', innerHTML: '', type: '', tabIndex: 0, focused: false, children,
    setAttribute: (k: string, v: string) => { attrs.set(k, v); }, attr: (k: string) => attrs.get(k),
    addEventListener: (e: string, fn: (ev?: unknown) => void) => { listeners.set(e, fn); }, fire: (e: string, ev?: unknown) => listeners.get(e)?.(ev),
    appendChild: (c: N) => { children.push(c); }, focus() { this.focused = true; }, closest: () => null,
  };
}
const TABS = [{ id: 'a', label: 'A', elId: 'tab-a', controls: 'pane-a' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }];
function mount(active = 'a') {
  stubDocument({ createElement: node });
  const host = node(), onSelect = vi.fn();
  const draw = (id: string) => tabRow(host as unknown as HTMLElement, TABS, id, onSelect);
  draw(active);
  return { host, onSelect, draw, tabs: () => host.children };
}
const key = (key: string) => ({ key, preventDefault() {} });

describe('tabRow', () => {
  it('renders a tablist with one selected tab and a roving tabindex', () => {
    const f = mount('b');
    expect(f.host.attr('role')).toBe('tablist');
    expect(f.host.className).toBe('tabrow');
    expect(f.tabs().map(b => b.attr('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(f.tabs().map(b => b.tabIndex)).toEqual([-1, 0, -1]);
    expect(f.tabs().map(b => b.attr('role'))).toEqual(['tab', 'tab', 'tab']);
  });
  it('maps elId to the button id and controls to aria-controls', () => {
    const f = mount();
    expect(f.tabs()[0].id).toBe('tab-a');
    expect(f.tabs()[0].attr('aria-controls')).toBe('pane-a');
    expect(f.tabs()[1].attr('aria-controls')).toBeUndefined();
  });
  it('a new tab in a fixed bar starts at the top of its panel; the open tab keeps the place (#3074)', () => {
    const f = mount('b'), panel = { scrollTop: 60 };
    f.tabs()[0].closest = selector => selector === '.tab-head' ? { parentElement: panel } : null;
    f.tabs()[1].fire('click');
    expect(panel.scrollTop).toBe(60);
    f.tabs()[2].fire('click');
    expect(panel.scrollTop).toBe(0);
  });
  it('a click selects and reports the id', () => {
    const f = mount();
    f.tabs()[2].fire('click');
    expect(f.onSelect).toHaveBeenCalledWith('c');
    expect(f.tabs()[2].attr('aria-selected')).toBe('true');
  });
  it('arrow keys move selection and focus, wrapping at both ends', () => {
    const f = mount();
    f.tabs()[0].fire('keydown', key('ArrowRight'));
    expect(f.onSelect).toHaveBeenLastCalledWith('b');
    expect(f.tabs()[1].focused).toBe(true);
    f.tabs()[0].fire('keydown', key('ArrowLeft'));
    expect(f.onSelect).toHaveBeenLastCalledWith('c');
    f.tabs()[2].fire('keydown', key('Home'));
    expect(f.onSelect).toHaveBeenLastCalledWith('a');
    f.tabs()[0].fire('keydown', key('End'));
    expect(f.onSelect).toHaveBeenLastCalledWith('c');
  });
  it('other keys do nothing', () => {
    const f = mount();
    f.tabs()[0].fire('keydown', key('x'));
    expect(f.onSelect).not.toHaveBeenCalled();
  });
  it('a repeat call with the same tabs keeps the buttons and only repaints the selection', () => {
    const f = mount();
    const before = [...f.tabs()];
    f.draw('c');
    expect(f.tabs()).toEqual(before);
    expect(f.tabs().every((b, i) => b === before[i])).toBe(true);
    expect(f.tabs().map(b => b.attr('aria-selected'))).toEqual(['false', 'false', 'true']);
  });
});
