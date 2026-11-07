import { t } from '../i18n';
import type { TextKey } from '../i18n';

/**
 * Setzt die Texte aller Elemente mit Übersetzungs-Attribut unter `root` neu (Aufruf beim Einhängen und bei jedem Sprachwechsel):
 *  - `data-i18n="schlüssel"`        → textContent
 *  - `data-i18n-html="schlüssel"`   → innerHTML (nur für eigene, vertrauenswürdige Texte mit festem Markup)
 *  - `data-i18n-title`, `-aria-label`, `-placeholder` → das gleichnamige Attribut
 * Schlüssel stehen in den Sprachdateien (`src/i18n/lang/`); unbekannte zeigt `t()` als Schlüssel an.
 */
export function applyI18n(root: ParentNode): void {
  const key = (el: Element, attr: string) => el.getAttribute(attr) as TextKey;
  // Unveränderten Text nicht neu schreiben: jede Zuweisung ersetzt den Textknoten, und WebKit verwirft einen Klick,
  // dessen Ziel zwischen pointerdown und pointerup neu gerendert wird (späte Konto-Antwort -> rerenderAllVisible).
  root.querySelectorAll('[data-i18n]').forEach(el => { const text = t(key(el, 'data-i18n')); if (el.textContent !== text) el.textContent = text; });
  root.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(key(el, 'data-i18n-html')); });
  for (const [attr, target] of [['data-i18n-title', 'title'], ['data-i18n-aria-label', 'aria-label'], ['data-i18n-placeholder', 'placeholder']] as const) {
    root.querySelectorAll(`[${attr}]`).forEach(el => el.setAttribute(target, t(key(el, attr))));
  }
}
