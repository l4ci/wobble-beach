import { t } from '../../i18n';
import { mountChipTip } from './help-tip';

export interface ChipOption<T> {
  value: T; label: string; cls?: string; color?: string; img?: string; title?: string; disabled?: boolean;
  /** Explanation for a disabled chip: it stays focusable and a click opens the help tooltip instead of picking. */
  tip?: string;
}

/** Disables a chip. With a `tip` the chip stays a tab stop (aria-disabled) and explains itself on click; call before adding the pick handler. */
export function disableChip(b: HTMLButtonElement, o: ChipOption<unknown>): void {
  if (o.tip) { b.setAttribute('aria-disabled', 'true'); b.classList.add('off', 'tip'); mountChipTip(b, o.tip); }
  else b.disabled = true;
}

// Wird einmal von app.js gesetzt: läuft nach jedem Klick NACH onPick (saveSettings + passende Ansicht neu zeichnen)
let afterPick: (el: HTMLElement) => void = () => {};
export function configureChips(cfg: { afterPick: (el: HTMLElement) => void }): void { afterPick = cfg.afterPick; }
/** The after-pick hook for controls that are not chips (the toggle switch). */
export function runAfterPick(el: HTMLElement): void { afterPick(el); }

export function chips<const T>(el: HTMLElement, options: readonly ChipOption<T>[], value: unknown, onPick: (v: T) => void, locked?: boolean): void {
  el.innerHTML = ''; el.classList.toggle('locked', !!locked);
  for (const o of options) {
    const b = document.createElement('button'); b.className = 'chip' + (o.value === value ? ' on' : '') + (o.cls ? ' ' + o.cls : '');
    b.textContent = o.label; if (o.color) b.style.background = o.color; if (o.img) b.style.backgroundImage = `url(${o.img})`; b.title = o.title || o.label;
    if (o.disabled) { disableChip(b, o); b.classList.add('off'); if (!o.tip) b.title += t('menu.chip.taken'); }
    b.addEventListener('click', () => { onPick(o.value); afterPick(el); });
    el.appendChild(b);
  }
}
export function mkChip(label: string, fn: (e: MouseEvent) => void, title?: string): HTMLButtonElement {
  const b = document.createElement('button'); b.className = 'chip'; b.textContent = label; if (title) b.title = title; b.addEventListener('click', fn); return b;
}
