import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureChips } from '../../../src/ui/components/chips';
import { toggleSwitch } from '../../../src/ui/components/toggle-switch';
import { setLang } from '../../../src/i18n';

afterEach(() => { vi.unstubAllGlobals(); setLang('de'); configureChips({ afterPick() {} }); });

interface N {
  className: string; textContent: string; innerHTML: string; disabled: boolean; type: string; children: N[];
  setAttribute(k: string, v: string): void; attr(k: string): string | undefined;
  addEventListener(e: string, fn: () => void): void; fire(e: string): void; appendChild(c: N): void;
}
function node(): N {
  const listeners = new Map<string, () => void>();
  const attrs = new Map<string, string>();
  const children: N[] = [];
  return {
    className: '', textContent: '', innerHTML: '', disabled: false, type: '', children,
    setAttribute: (k: string, v: string) => { attrs.set(k, v); }, attr: (k: string) => attrs.get(k),
    addEventListener: (e: string, fn: () => void) => { listeners.set(e, fn); }, fire: (e: string) => listeners.get(e)?.(),
    appendChild: (c: N) => { children.push(c); },
  };
}
function mount(checked: boolean, opts?: { labelledBy?: string; disabled?: boolean }) {
  vi.stubGlobal('document', { createElement: node });
  const host = node(), onChange = vi.fn(), afterPick = vi.fn();
  configureChips({ afterPick });
  const b = toggleSwitch(host as unknown as HTMLElement, checked, onChange, opts) as unknown as N;
  return { host, b, onChange, afterPick, txt: () => b.children[1].textContent };
}

describe('toggleSwitch', () => {
  it('renders a switch button with its checked state and the state word', () => {
    const f = mount(false);
    expect(f.b.attr('role')).toBe('switch');
    expect(f.b.attr('aria-checked')).toBe('false');
    expect(f.b.type).toBe('button');
    expect(f.txt()).toBe('Aus');
    expect(f.host.children).toEqual([f.b]);
  });
  it('shows the English state words', () => {
    setLang('en');
    expect(mount(true).txt()).toBe('On');
    expect(mount(false).txt()).toBe('Off');
  });
  it('a click flips the state, calls onChange once and runs the after-pick hook with the host', () => {
    const f = mount(false);
    f.b.fire('click');
    expect(f.onChange).toHaveBeenCalledTimes(1);
    expect(f.onChange).toHaveBeenCalledWith(true);
    expect(f.b.attr('aria-checked')).toBe('true');
    expect(f.txt()).toBe('An');
    expect(f.afterPick).toHaveBeenCalledWith(f.host);
    f.b.fire('click');
    expect(f.onChange).toHaveBeenLastCalledWith(false);
  });
  it('a disabled switch does not toggle', () => {
    const f = mount(true, { disabled: true });
    expect(f.b.disabled).toBe(true);
    f.b.fire('click');
    expect(f.onChange).not.toHaveBeenCalled();
  });
  it('labelledBy becomes aria-labelledby', () => {
    expect(mount(false, { labelledBy: 'l-x' }).b.attr('aria-labelledby')).toBe('l-x');
    expect(mount(false).b.attr('aria-labelledby')).toBeUndefined();
  });
});
