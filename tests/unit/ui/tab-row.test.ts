import { afterEach, describe, expect, it, vi } from 'vitest';
import { tabRow } from '../../../src/ui/components/tab-row';
import { stubDocument } from './fake-dom';

afterEach(() => vi.unstubAllGlobals());

interface N {
  id: string; className: string; textContent: string; innerHTML: string; type: string; tabIndex: number; focused: boolean; children: N[];
  setAttribute(k: string, v: string): void; attr(k: string): string | undefined;
  addEventListener(e: string, fn: (ev?: unknown) => void): void; fire(e: string, ev?: unknown): void;
  appendChild(c: N): void; focus(): void; closest(): null;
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

describe('tabRow counts and icons (#3253)', () => {
  const withAppend = (): N => Object.assign(node(), { append(this: N, ...items: (N | string)[]) { this.children.push(...items.filter((x): x is N => typeof x !== 'string')); } });
  const draw = (host: N, tabs: Parameters<typeof tabRow>[1]) => tabRow(host as unknown as HTMLElement, tabs, 'a', () => {});
  it('shows a quiet number after the word and changes it without rebuilding the buttons', () => {
    stubDocument({ createElement: withAppend });
    const host = withAppend();
    draw(host, [{ id: 'a', label: 'A', count: 2 }, { id: 'b', label: 'B', count: 0 }]);
    const [a, b] = host.children, count = a.children[0] as N & { hidden?: boolean };
    expect([count.className, count.textContent, count.hidden]).toEqual(['tab-count', '2', false]);
    expect(b.children).toHaveLength(0);
    draw(host, [{ id: 'a', label: 'A', count: 0 }, { id: 'b', label: 'B', count: 5, gold: true }]);
    expect(host.children[0]).toBe(a);
    expect(count.hidden).toBe(true);
    expect([b.children[0].className, b.children[0].textContent]).toEqual(['tab-count tab-gold', '5']);
  });
  it('sets the icon, hidden from assistive technology, above the word', () => {
    stubDocument({ createElement: withAppend });
    const host = withAppend();
    draw(host, [{ id: 'a', label: 'Sound', icon: '<svg></svg>' }]);
    expect(host.className).toBe('tabrow tabrow-icons');
    const [mark, word] = host.children[0].children;
    expect([mark.className, mark.attr('aria-hidden'), mark.innerHTML, word.textContent]).toEqual(['tab-ico', 'true', '<svg></svg>', 'Sound']);
  });
});
