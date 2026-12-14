import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderSlot, type SlotOpts } from '../../../src/ui/components/slot';
import { t } from '../../../src/i18n';
import { stubDocument } from './fake-dom';

/** Element double that records attributes and children, enough for the guest slot. */
class Fake {
  attrs: Record<string, string> = {};
  children: Fake[] = [];
  className = ''; textContent = ''; title = ''; value = ''; innerHTML = ''; maxLength = 0; placeholder = ''; spellcheck = true;
  classList = { add() {}, toggle() {} };
  style: Record<string, string> = {};
  setAttribute(name: string, value: string) { this.attrs[name] = value; }
  addEventListener() {}
  append(...c: Fake[]) { this.children.push(...c); }
  prepend(...c: Fake[]) { this.children.unshift(...c); }
  appendChild(c: Fake) { this.children.push(c); return c; }
  insertAdjacentHTML() {}
  get lastChild() { return this.children[this.children.length - 1]; }
}

afterEach(() => vi.unstubAllGlobals());

describe('guest slot dice button (#883)', () => {
  it('has the translated name and hides the drawn dice from assistive technology', () => {
    stubDocument({ createElement: () => new Fake(), createTextNode: (text: string) => Object.assign(new Fake(), { textContent: text }) });
    const slot = renderSlot({ label: 'P1', color: 'Orange', name: 'Zed', colors: [], onRnd() {}, onDetach() {}, onName() {}, onColor() {}, onAttach() {}, onDevice() {} } as SlotOpts<string>) as unknown as Fake;
    const row = slot.children[0], dice = row.children[1];
    expect(dice.attrs['aria-label']).toBe(t('screens.common.randomName'));
    expect(dice.title).toBe(t('screens.common.randomName'));
    expect(dice.children[0].attrs['data-icon']).toBe('mark:dice');
    expect(dice.children[0].innerHTML).toContain('aria-hidden="true"');
    expect(dice.children.map(c => c.textContent).join('')).not.toContain('🎲');
  });
});
