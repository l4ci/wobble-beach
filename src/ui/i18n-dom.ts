import { t } from '../i18n';
import type { TextKey } from '../i18n';

/**
 * Resets the texts of all elements with a translation attribute under `root` (called on mount and on every language change):
 *  - `data-i18n="key"`        → textContent
 *  - `data-i18n-html="key"`   → innerHTML (only for own, trusted texts with fixed markup)
 *  - `data-i18n-title`, `-aria-label`, `-placeholder` → the attribute of the same name
 * `self`: `root` itself too (a screen mounted later, #1878; its card carries its own attributes).
 * Keys live in the language files (`src/i18n/lang/`); `t()` shows unknown ones as the key.
 */
export function applyI18n(root: ParentNode, self = false): void {
  const key = (el: Element, attr: string) => el.getAttribute(attr) as TextKey;
  const all = (selector: string): Element[] => self && root instanceof Element
    ? [root, ...root.querySelectorAll(selector)].filter(el => el.matches(selector)) : [...root.querySelectorAll(selector)];
  // Do not rewrite unchanged text: every assignment replaces the text node, and WebKit drops a click
  // whose target is re-rendered between pointerdown and pointerup (late account reply -> rerenderAllVisible).
  all('[data-i18n]').forEach(el => { const text = t(key(el, 'data-i18n')); if (el.textContent !== text) el.textContent = text; });
  all('[data-i18n-html]').forEach(el => { el.innerHTML = t(key(el, 'data-i18n-html')); });
  for (const [attr, target] of [['data-i18n-title', 'title'], ['data-i18n-aria-label', 'aria-label'], ['data-i18n-placeholder', 'placeholder']] as const) {
    all(`[${attr}]`).forEach(el => el.setAttribute(target, t(key(el, attr))));
  }
}
