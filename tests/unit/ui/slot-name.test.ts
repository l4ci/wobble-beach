import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYER_NAME_MAX } from '@wobble/shared/protocol';
import { renderSlot, type SlotOpts } from '../../../src/ui/components/slot';
import { stubDocument } from './fake-dom';

/** Element double that keeps its children and listeners, enough for the name field of a guest slot. */
class Fake {
  children: Fake[] = []; listeners: Record<string, () => void> = {};
  className = ''; textContent = ''; title = ''; value = ''; innerHTML = ''; maxLength = 0; placeholder = ''; spellcheck = true;
  classList = { add() {}, toggle() {} };
  style: Record<string, string> = {};
  setAttribute() {}
  addEventListener(event: string, run: () => void) { this.listeners[event] = run; }
  append(...c: Fake[]) { this.children.push(...c); }
  prepend(...c: Fake[]) { this.children.unshift(...c); }
  appendChild(c: Fake) { this.children.push(c); return c; }
  insertAdjacentHTML() {}
}

afterEach(() => vi.unstubAllGlobals());

describe('guest slot name field (#2785)', () => {
  /** A slot whose session keeps the last non-empty name, as both setup screens do. */
  function field(name: string) {
    stubDocument({ createElement: () => new Fake(), createTextNode: () => new Fake() });
    const session = { name };
    const slot = renderSlot({ label: 'P1', color: 'Orange', name, colors: [], onRnd() {}, onDetach() {}, onName: v => { if (v) session.name = v; }, onColor() {}, onAttach() {}, onDevice() {} } as SlotOpts<string>) as unknown as Fake;
    const input = slot.children[0].children[0];
    return { session, input, type: (value: string) => { input.value = value; input.listeners.input(); }, blur: () => input.listeners.blur() };
  }

  it('shows the name the match uses after an emptied field loses focus', () => {
    const f = field('Max');
    for (const value of ['Ma', 'M', '']) f.type(value);
    f.blur();
    expect(f.session.name).toBe('M');
    expect(f.input.value).toBe('M');
  });
  it('shows the untouched name when the field is cleared at once', () => {
    const f = field('Max');
    f.type(''); f.blur();
    expect(f.session.name).toBe('Max');
    expect(f.input.value).toBe('Max');
  });
  it('takes the shared name limit', () => { expect(field('Max').input.maxLength).toBe(PLAYER_NAME_MAX); });
});
