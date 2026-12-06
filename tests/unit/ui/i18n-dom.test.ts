import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { applyI18n } from '../../../src/ui/i18n-dom';

afterEach(() => setLang('de'));

/** Browser-free fake: counts writes to textContent (each one replaces the text node). */
function fakeLabel(key: string) {
  const el = { writes: 0, text: '', getAttribute: (name: string) => name === 'data-i18n' ? key : null,
    get textContent() { return el.text; }, set textContent(v: string) { el.writes++; el.text = v; } };
  return el;
}
const rootOf = (label: ReturnType<typeof fakeLabel>) => ({
  querySelectorAll: (selector: string) => selector === '[data-i18n]' ? [label] : [],
}) as unknown as ParentNode;

describe('applyI18n', () => {
  it('leaves unchanged text alone so a click in progress keeps its text node (WebKit drops the click otherwise)', () => {
    setLang('en');
    const label = fakeLabel('screens.common.back');
    applyI18n(rootOf(label));
    expect(label.writes).toBe(1);
    applyI18n(rootOf(label));
    expect(label.writes).toBe(1);
  });
  it('rewrites once the language changes', () => {
    setLang('en');
    const label = fakeLabel('screens.common.back');
    applyI18n(rootOf(label));
    const english = label.text;
    setLang('de');
    applyI18n(rootOf(label));
    expect(label.text).not.toBe(english);
    expect(label.writes).toBe(2);
  });
});
