import type { IconId } from '../../config/icon-ids';
import type { IconRegistry } from '../../render/icons/registry';
import { icon } from './icon';
import { t } from '../../i18n';
import { mountChipTip } from './help-tip';

export interface ChipOption<T> {
  value: T; label: string; cls?: string; color?: string; img?: string; title?: string; disabled?: boolean;
  icon?: { id: IconId; registry: IconRegistry };
  /** Explanation for a disabled chip: it stays focusable and a click opens the help tooltip instead of picking. */
  tip?: string;
}

/** Decorative drawing plus literal text: callers never pass HTML as a chip label. */
export function renderChipLabel(b: HTMLButtonElement, option: Pick<ChipOption<unknown>, 'label' | 'icon'>): void {
  b.textContent = option.label;
  if (option.icon) {
    const drawing = document.createElement('span');
    drawing.className = 'inline-icon';
    drawing.setAttribute('data-icon', option.icon.id);
    drawing.innerHTML = icon(option.icon.id, option.icon.registry);
    b.prepend(drawing, document.createTextNode(' '));
  }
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

/** Keep a rule pick in place while its owner synchronously rebuilds the controls (including the host in the online lobby). */
export function preserveControlPosition(el: HTMLElement, button: HTMLButtonElement, pick: () => void): void {
  const index = [...el.querySelectorAll('button')].indexOf(button);
  const offsets: { node: HTMLElement; top: number; left: number }[] = [];
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    offsets.push({ node, top: node.scrollTop, left: node.scrollLeft });
  }
  pick();
  const host = el.id ? document.getElementById(el.id) : el;
  const replacement = host?.querySelectorAll('button')[index];
  // Use the picked button rather than activeElement: Safari taps do not always focus buttons.
  if (replacement && !replacement.disabled && !replacement.closest('[hidden], [inert]')) replacement.focus({ preventScroll: true });
  // Rebuilding a long list can temporarily shrink its scroll range; focus restoration alone cannot undo that clamp.
  for (const { node, top, left } of offsets) { node.scrollTop = top; node.scrollLeft = left; }
}

export function chips<const T>(el: HTMLElement, options: readonly ChipOption<T>[], value: unknown, onPick: (v: T) => void, locked?: boolean, preservePosition = false): void {
  el.innerHTML = ''; el.classList.toggle('locked', !!locked);
  for (const o of options) {
    const b = document.createElement('button'); b.className = 'chip' + (o.value === value ? ' on' : '') + (o.cls ? ' ' + o.cls : '');
    renderChipLabel(b, o); if (o.color) b.style.background = o.color; if (o.img) b.style.backgroundImage = `url(${o.img})`; b.title = o.title || o.label;
    if (o.disabled) { disableChip(b, o); b.classList.add('off'); if (!o.tip) b.title += t('menu.chip.taken'); }
    // A locked row (the pause, a running bracket) keeps its chips focusable for reading but never picks: pointer-events:none stops only the mouse.
    b.addEventListener('click', () => {
      if (locked) return;
      const pick = (): void => { onPick(o.value); afterPick(el); };
      if (preservePosition) preserveControlPosition(el, b, pick); else pick();
    });
    el.appendChild(b);
  }
}
export function mkChip(label: string, fn: (e: MouseEvent) => void, title?: string): HTMLButtonElement {
  const b = document.createElement('button'); b.className = 'chip'; b.textContent = label; if (title) b.title = title; b.addEventListener('click', fn); return b;
}
