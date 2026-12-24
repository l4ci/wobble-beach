import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropdown, type DropdownOption } from '../../../src/ui/components/dropdown';
import { registry as marks } from '../../../src/render/icons/mark-registry';
import { stubDocument } from './fake-dom';

// The unit suite runs in node: a small element fake that holds the tree dropdown() builds, enough to read its
// markup without opening the list (opening needs layout; tests/ui-library/dropdown.spec.ts drives that in a browser).
class El {
  children: El[] = []; attrs = new Map<string, string>(); classes = new Set<string>(); dataset: Record<string, string> = {};
  style: Record<string, string> = {}; listeners = new Map<string, (() => void)[]>();
  id = ''; title = ''; type = ''; hidden = false; disabled = false; tabIndex = 0; private text = ''; private html = '';
  constructor(readonly tagName: string) {}
  get className(): string { return [...this.classes].join(' '); }
  set className(v: string) { this.classes = new Set(v.split(' ').filter(Boolean)); }
  get classList() { const c = this.classes; return { add: (...n: string[]) => n.forEach(x => c.add(x)), remove: (...n: string[]) => n.forEach(x => c.delete(x)), contains: (n: string) => c.has(n), toggle: (n: string, on?: boolean) => { if (on ?? !c.has(n)) c.add(n); else c.delete(n); } }; }
  get textContent(): string { return this.children.length ? this.children.map(c => c.textContent).join('') : this.text; }
  set textContent(v: string) { this.children = []; this.html = ''; this.text = v; }
  get innerHTML(): string { return this.html; }
  set innerHTML(v: string) { this.children = []; this.text = ''; this.html = v; }
  append(...n: El[]): void { this.text = ''; this.children.push(...n); }
  prepend(...n: El[]): void { this.text = ''; this.children.unshift(...n); }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string): void { this.attrs.delete(k); }
  addEventListener(type: string, fn: () => void): void { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  click(): void { this.listeners.get('click')?.forEach(fn => fn()); }
  /** Descendants carrying the class, depth first. */
  find(cls: string): El[] { return this.children.flatMap(c => [...(c.classes.has(cls) ? [c] : []), ...c.find(cls)]); }
}

const mount = <T,>(options: readonly DropdownOption<T>[], value: T, onPick: (v: T) => void = () => {}) => {
  stubDocument({ createElement: (tag: string) => new El(tag) });
  vi.stubGlobal('MutationObserver', class { observe(): void {} disconnect(): void {} });
  const host = new El('div');
  dropdown(host as unknown as HTMLElement, options, value, onPick, { ariaLabel: 'Punkte' });
  const val = host.find('dd-val')[0], items = host.find('dd-opt');
  return { host, val, items };
};
afterEach(() => { vi.unstubAllGlobals(); });

const points = [
  { value: 7, label: '7', icon: { id: 'mark:dice', registry: marks } },
  { value: 11, label: '11', icon: { id: 'mark:lock', registry: marks } },
  { value: 15, label: '15', icon: { id: 'mark:person', registry: marks } },
] as const;

describe('dropdown with icons (#1204 T2)', () => {
  it('the closed control shows the icon and the name of the current option', () => {
    const { host, val } = mount(points, 11);
    expect(host.find('dd')[0].classes.has('dd-icons')).toBe(true);
    const [ic] = val.find('dd-ic');
    expect(ic?.dataset.icon).toBe('mark:lock');
    expect(ic.innerHTML).toContain('<svg');
    expect(ic.getAttribute('aria-hidden')).toBe('true');
    expect(val.textContent).toBe('11');
  });

  it('each option row carries its icon and name; only the current option shows the check', () => {
    const { items } = mount(points, 11);
    expect(items.map(li => li.find('dd-ic')[0]?.dataset.icon)).toEqual(['mark:dice', 'mark:lock', 'mark:person']);
    expect(items.map(li => li.find('dd-txt')[0]?.textContent)).toEqual(['7', '11', '15']);
    expect(items.map(li => li.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(items.map(li => li.find('dd-check')[0]?.hidden)).toEqual([true, false, true]);
    expect(items[1].find('dd-check')[0].getAttribute('aria-hidden')).toBe('true');
  });

  it('a pick moves the check and the closed icon to the new option', () => {
    const picked: number[] = [];
    const { val, items } = mount(points, 11, v => picked.push(v));
    items[2].click();
    expect(picked).toEqual([15]);
    expect(items.map(li => li.find('dd-check')[0]?.hidden)).toEqual([true, true, false]);
    expect(val.find('dd-ic')[0]?.dataset.icon).toBe('mark:person');
    expect(val.textContent).toBe('15');
  });

  it('an option without an icon keeps an empty icon slot so the names line up', () => {
    const { items } = mount<number>([{ value: 0, label: 'Zufall' }, ...points], 7);
    expect(items[0].find('dd-ic')).toHaveLength(1);
    expect(items[0].find('dd-ic')[0].innerHTML).toBe('');
    expect(items[0].find('dd-txt')[0].textContent).toBe('Zufall');
  });
});

describe('dropdown without icons (settings) keeps today\'s markup', () => {
  it('option rows and the closed value are plain text, with no icon, name span or check', () => {
    const { host, val, items } = mount([{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }], 'en');
    expect(host.find('dd')[0].className).toBe('dd');
    expect(val.children).toHaveLength(0);
    expect(val.textContent).toBe('English');
    expect(items.map(li => li.children.length)).toEqual([0, 0]);
    expect(items.map(li => li.textContent)).toEqual(['Deutsch', 'English']);
  });
});

describe('dropdown with pictures (#2815)', () => {
  const arenas = [{ value: 0, label: 'Strand', picture: vi.fn() }, { value: 9, label: 'Zufällig', picture: vi.fn() }];

  it('each row has a hidden picture slot before its name; the closed control stays plain text', () => {
    const { host, val, items } = mount(arenas, 9);
    expect(host.find('dd')[0].classes.has('dd-pictures')).toBe(true);
    expect(items.map(li => li.children[0]?.className)).toEqual(['dd-pic', 'dd-pic']);
    expect(items.map(li => li.find('dd-pic')[0]?.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    expect(items.map(li => li.find('dd-txt')[0]?.textContent)).toEqual(['Strand', 'Zufällig']);
    expect(items.map(li => li.find('dd-check')[0]?.hidden)).toEqual([true, false]);
    expect(val.children).toHaveLength(0);
    expect(val.textContent).toBe('Zufällig');
  });

  it('asks for no picture before the list opens', () => {
    mount(arenas, 0);
    for (const { picture } of arenas) expect(picture).not.toHaveBeenCalled();
  });
});
