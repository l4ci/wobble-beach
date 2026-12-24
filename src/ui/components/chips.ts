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

/**
 * The one focus rule across a control rebuild: after `pick` a replaced button hands focus to the button at the
 * same index in the same host (looked up again by id), and the scroll offsets of the host and its ancestors are kept.
 * With `sameCount`, a host whose button count changed is a different control set, so focus is left alone then.
 */
export function preserveControlPosition(el: HTMLElement, button: HTMLButtonElement, pick: () => void, sameCount = false): void {
  const before = [...el.querySelectorAll('button')];
  const index = before.indexOf(button);
  const offsets: { node: HTMLElement; top: number; left: number }[] = [];
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    offsets.push({ node, top: node.scrollTop, left: node.scrollLeft });
  }
  pick();
  const host = el.id ? document.getElementById(el.id) : el;
  const after = host?.querySelectorAll('button');
  // A button that is still connected was not redrawn (Play, Start, a fixed tab): its focus stays where it is.
  const replacement = button.isConnected ? undefined : !sameCount || after?.length === before.length ? after?.[index] : undefined;
  // Use the picked button rather than activeElement: Safari taps do not always focus buttons.
  if (replacement && !replacement.disabled && !replacement.closest('[hidden], [inert]')) replacement.focus({ preventScroll: true });
  // Rebuilding a long list can temporarily shrink its scroll range; focus restoration alone cannot undo that clamp.
  for (const { node, top, left } of offsets) { node.scrollTop = top; node.scrollLeft = left; }
}

/**
 * A screen redraw keeps keyboard and pad focus through `preserveControlPosition`: the focused button inside `scope`
 * and its nearest host with an id. A control row keeps the index even when its own pick changed its chip count
 * (a device that was listed only because it was selected). A button in a player slot whose host holds the whole
 * slot list needs the same count: adding or removing a player shifts every index after it.
 */
export function keepControlFocus(scope: HTMLElement, rebuild: () => void): void {
  const active = document.activeElement as HTMLButtonElement | null;
  const host = active?.tagName === 'BUTTON' && scope.contains(active) ? active.closest<HTMLElement>('[id]:not(button)') : null;
  if (!active || !host || !scope.contains(host)) { rebuild(); return; }
  const slot = active.closest('.slot');
  preserveControlPosition(host, active, rebuild, !!slot && slot !== host && host.contains(slot));
}

/** A chip whose look (`on`) and spoken state (`aria-pressed`) come from one flag; `null` is a plain action without a state. */
export function choiceChip(selected: boolean | null): HTMLButtonElement {
  const b = document.createElement('button'); b.className = 'chip' + (selected ? ' on' : '');
  if (selected !== null) b.setAttribute('aria-pressed', String(selected));
  return b;
}

/**
 * A pick calls this row's callback once; the owner saves and redraws through that callback.
 * `value === null` is a row of actions (attach a profile): nothing can be selected, so its chips carry no state.
 */
export function chips<const T>(el: HTMLElement, options: readonly ChipOption<T>[], value: unknown, onPick: (v: T) => void, locked?: boolean, preservePosition = false): void {
  el.innerHTML = ''; el.classList.toggle('locked', !!locked);
  for (const o of options) {
    const b = choiceChip(value === null ? null : o.value === value); if (o.cls) b.className += ' ' + o.cls;
    renderChipLabel(b, o); if (o.color) b.style.background = o.color; if (o.img) b.style.backgroundImage = `url(${o.img})`; b.title = o.title || o.label;
    if (o.disabled) { disableChip(b, o); b.classList.add('off'); if (!o.tip) b.title += t('menu.chip.taken'); }
    // A locked row (the pause, a running bracket) keeps its chips focusable for reading but never picks: pointer-events:none stops only the mouse.
    b.addEventListener('click', () => {
      if (locked) return;
      const pick = (): void => { onPick(o.value); };
      if (preservePosition) preserveControlPosition(el, b, pick); else pick();
    });
    el.appendChild(b);
  }
}
export function mkChip(label: string, fn: (e: MouseEvent) => void, title?: string): HTMLButtonElement {
  const b = document.createElement('button'); b.className = 'chip'; b.textContent = label; if (title) b.title = title; b.addEventListener('click', fn); return b;
}
