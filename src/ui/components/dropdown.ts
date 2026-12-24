import { readSafeAreaInsets } from '../dom';
import { preserveControlPosition, type ChipOption } from './chips';
import { icon } from './icon';
import { menuZoom } from '../zoom';

/** `icon` is a decorative drawing before the name, in the control and in the option row (#1204); the name stays the accessible text. */
export interface DropdownOption<T> {
  value: T; label: string; disabled?: boolean; icon?: ChipOption<T>['icon'];
  /** Fills the decorative picture slot before the name in the option row (#2815); called each time the list opens. The closed control shows the name alone. */
  picture?: (slot: HTMLElement) => void;
}
export interface DropdownOptions {
  labelledBy?: string; ariaLabel?: string; disabled?: boolean;
  /** Rule editors rebuild after picks; keep their scroll offsets and the picked control focused. */
  preservePosition?: boolean;
}

const MARGIN = 8;
let uid = 0;
let closeOpen: (() => void) | null = null;
let openControl: { move(to: 'next' | 'prev'): void; pick(): void; close(): void } | null = null;

export type DropdownAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'pause';
/**
 * Menu actions (keyboard map and gamepad) while a list is open: up and down move the highlight, confirm
 * picks, back and pause close the list, left and right do nothing. Returns false when no list is open,
 * so the menu navigation takes the action as usual.
 */
export function dropdownAction(action: DropdownAction): boolean {
  const c = openControl; if (!c) return false;
  if (action === 'up') c.move('prev'); else if (action === 'down') c.move('next');
  else if (action === 'confirm') c.pick(); else if (action === 'back' || action === 'pause') c.close();
  return true;
}

/**
 * One select-only combobox (WAI-ARIA: role="combobox" button + role="listbox" popup) for a setting with
 * too many values for chips. The host is rebuilt on every call. Keyboard: Enter, Space, ArrowDown and
 * ArrowUp open; arrows, Home, End and typing a letter move; Enter or Space picks; Escape and Tab close
 * (the keys the dropdown handles never reach the menu navigation, and `dropdownAction` takes the menu's
 * gamepad actions while a list is open); focus stays on the button. An open list closes by itself when
 * its screen is hidden, its panel starts closing, it is detached, the page scrolls or focus leaves. The list is fixed
 * to the viewport, opens below or above the button, and scrolls when the space is short. A pick calls
 * `onPick`; the owner saves and redraws through that callback. When any option has an icon, the
 * control and every row show icon and name and the current row carries a check; without icons the markup is plain text. When any option has a
 * picture, the rows show picture, name and check.
 */
export function dropdown<const T>(el: HTMLElement, options: readonly DropdownOption<T>[], value: unknown, onPick: (v: T) => void, opts: DropdownOptions = {}): HTMLButtonElement {
  closeOpen?.();
  el.innerHTML = '';
  const id = `dd${++uid}`;
  const wrap = document.createElement('span'); wrap.className = 'dd';
  const withIcons = options.some(o => o.icon), withPictures = options.some(o => o.picture);
  if (withIcons) wrap.classList.add('dd-icons');
  if (withPictures) wrap.classList.add('dd-pictures');
  /** Icon slot and name; an option without an icon keeps an empty slot so the names line up. */
  const named = (o: DropdownOption<T>): HTMLSpanElement[] => {
    const ic = document.createElement('span'); ic.className = 'inline-icon dd-ic'; ic.setAttribute('aria-hidden', 'true');
    if (o.icon) { ic.dataset.icon = o.icon.id; ic.innerHTML = icon(o.icon.id, o.icon.registry); }
    const txt = document.createElement('span'); txt.className = 'dd-txt'; txt.textContent = o.label;
    return [ic, txt];
  };
  /** Picture slot and name of a row; the slot is empty until the list opens. */
  const pictured = (o: DropdownOption<T>): HTMLSpanElement[] => {
    const pic = document.createElement('span'); pic.className = 'dd-pic'; pic.setAttribute('aria-hidden', 'true'); pics.push(pic);
    const txt = document.createElement('span'); txt.className = 'dd-txt'; txt.textContent = o.label;
    return [pic, txt];
  };
  const checks: HTMLSpanElement[] = [], pics: HTMLSpanElement[] = [];
  const b = document.createElement('button'); b.type = 'button'; b.className = 'dd-btn';
  b.setAttribute('role', 'combobox'); b.setAttribute('aria-haspopup', 'listbox'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', `${id}-list`);
  if (opts.labelledBy) b.setAttribute('aria-labelledby', `${opts.labelledBy} ${id}-val`);
  else if (opts.ariaLabel) b.setAttribute('aria-label', opts.ariaLabel);
  const val = document.createElement('span'); val.className = 'dd-val'; val.id = `${id}-val`;
  const caret = document.createElement('span'); caret.className = 'dd-caret'; caret.setAttribute('aria-hidden', 'true');
  b.append(val, caret);
  const list = document.createElement('ul'); list.className = 'dd-list'; list.id = `${id}-list`; list.setAttribute('role', 'listbox'); list.hidden = true; list.tabIndex = -1;
  if (opts.labelledBy) list.setAttribute('aria-labelledby', opts.labelledBy); else if (opts.ariaLabel) list.setAttribute('aria-label', opts.ariaLabel);
  // Cancel mouse focus transfer, including compatibility mouse events after touch. Cancelling pointerdown suppresses option clicks in mobile WebKit.
  list.addEventListener('mousedown', e => e.preventDefault());
  const items = options.map((o, i) => {
    const li = document.createElement('li'); li.className = 'dd-opt'; li.id = `${id}-o${i}`; li.setAttribute('role', 'option'); li.title = o.label;
    if (withIcons || withPictures) {
      const check = document.createElement('span'); check.className = 'dd-check'; check.setAttribute('aria-hidden', 'true'); check.textContent = '\u2713'; check.hidden = true;
      li.append(...(withPictures ? pictured(o) : named(o)), check); checks.push(check);
    } else li.textContent = o.label;
    if (o.disabled) li.setAttribute('aria-disabled', 'true');
    li.addEventListener('click', () => { if (!o.disabled) pick(i); });
    list.append(li);
    return li;
  });
  let selected = -1;
  const mark = (i: number): void => {
    selected = i;
    if (withIcons) { val.textContent = ''; if (i >= 0) val.append(...named(options[i])); } else val.textContent = i >= 0 ? options[i].label : '';
    items.forEach((li, k) => li.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    checks.forEach((c, k) => { c.hidden = k !== i; });
  };
  mark(options.findIndex(o => o.value === value));
  wrap.append(b, list); el.append(wrap);
  if (opts.disabled) { b.disabled = true; return b; }

  let active = -1, typed = '', typedAt = 0;
  const anchor = { top: 0, left: 0 };
  const isOpen = (): boolean => !list.hidden;
  const enabled = (i: number): boolean => i >= 0 && i < options.length && !options[i].disabled;
  const step = (from: number, dir: 1 | -1): number => { for (let i = from + dir; i >= 0 && i < options.length; i += dir) if (enabled(i)) return i; return from; };
  const setActive = (i: number): void => {
    active = i;
    items.forEach((li, k) => li.classList.toggle('active', k === i));
    if (i >= 0) { b.setAttribute('aria-activedescendant', items[i].id); items[i].scrollIntoView({ block: 'nearest' }); } else b.removeAttribute('aria-activedescendant');
  };
  /** Fixes the list to the viewport under (or, when short of room, over) the button; it scrolls inside the free space. */
  const place = (): void => {
    const r = b.getBoundingClientRect(), vh = window.innerHeight, vw = window.innerWidth, safe = readSafeAreaInsets(), z = menuZoom(list);
    anchor.top = r.top; anchor.left = r.left;
    const below = vh - safe.bottom - r.bottom - MARGIN, above = r.top - safe.top - MARGIN;
    const up = below < Math.min(list.scrollHeight, 220) * z && above > below;   // the list's own lengths against window pixels (#2584)
    const room = Math.max(96, up ? above : below);
    const width = Math.min(Math.max(r.width, withPictures ? 236 * z : 160), vw - safe.left - safe.right - 2 * MARGIN);
    // The picture list is wider than its button: in the right half of the window it grows to the left, so it stays on the card.
    const from = withPictures && r.left + r.right > vw ? r.right - width : r.left;
    const left = Math.max(safe.left + MARGIN, Math.min(from, vw - safe.right - MARGIN - width));
    Object.assign(list.style, { left: `${left / z}px`, width: `${width / z}px`, maxHeight: `${room / z}px`, top: '0px' });
    const top = up ? r.top - 4 - list.offsetHeight * z : r.bottom + 4;
    list.style.top = `${top / z}px`;
    // A transformed ancestor (the panel's open and close animation) makes fixed coordinates relative to its box and scales them: close the gap.
    let x = left / z, y = top / z;
    for (let pass = 0; pass < 2; pass++) {
      const g = list.getBoundingClientRect();
      if (Math.abs(g.left - left) <= .5 && Math.abs(g.top - top) <= .5) break;
      const k = g.width / (list.offsetWidth || 1) || 1;
      x += (left - g.left) / k; y += (top - g.top) / k;
      Object.assign(list.style, { left: `${x}px`, top: `${y}px` });
    }
    list.classList.toggle('up', up);
  };
  const onOutside = (e: Event): void => { if (!wrap.contains(e.target as Node)) close(false); };
  const onMove = (): void => { if (isOpen()) place(); };
  // A scroll that moved the button closes the list; one that arrives after the list was placed (the browser scrolled the control into view first) does not.
  const onScroll = (e: Event): void => {
    if (list.contains(e.target as Node)) return;
    const r = b.getBoundingClientRect();
    if (Math.abs(r.top - anchor.top) > 1 || Math.abs(r.left - anchor.left) > 1) close(false);
  };
  const watch = new MutationObserver(() => { if (!wrap.isConnected || wrap.closest('[hidden],[inert],.is-closing')) close(false); });
  const move = (to: 'next' | 'prev'): void => setActive(step(active, to === 'next' ? 1 : -1));
  function open(): void {
    if (isOpen()) return;
    closeOpen?.();
    list.hidden = false; b.setAttribute('aria-expanded', 'true'); wrap.classList.add('open');
    place();
    pics.forEach((pic, i) => options[i].picture?.(pic));
    setActive(enabled(selected) ? selected : step(-1, 1));
    document.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('resize', onMove); document.addEventListener('scroll', onScroll, true); document.addEventListener('animationend', onMove, true);
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'inert', 'class'] });
    closeOpen = () => close(false);
    openControl = { move, pick: () => { if (enabled(active)) pick(active); else close(true); }, close: () => close(true) };
  }
  function close(refocus: boolean): void {
    if (!isOpen()) return;
    list.hidden = true; b.setAttribute('aria-expanded', 'false'); wrap.classList.remove('open'); setActive(-1);
    document.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('resize', onMove); document.removeEventListener('scroll', onScroll, true); document.removeEventListener('animationend', onMove, true);
    watch.disconnect();
    closeOpen = null; openControl = null;
    if (refocus && b.isConnected) b.focus();
  }
  function pick(i: number): void {
    const commit = (): void => {
      close(true);
      mark(i); onPick(options[i].value);
    };
    if (opts.preservePosition) preserveControlPosition(el, b, commit); else commit();
  }
  b.addEventListener('click', () => { if (isOpen()) close(true); else open(); });
  b.addEventListener('keyup', (e: KeyboardEvent) => { if (e.key === ' ') e.preventDefault(); });   // no native click after a Space handled on keydown
  b.addEventListener('blur', () => close(false));
  b.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key;
    const own = (): void => { e.preventDefault(); e.stopPropagation(); };   // the menu navigation must not see keys the dropdown handles
    if (!isOpen()) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') { own(); open(); }
      return;
    }
    if (k === 'Tab') { close(false); return; }
    if (k === 'Escape') { own(); close(true); }
    else if (k === 'ArrowDown') { own(); move('next'); }
    else if (k === 'ArrowUp') { own(); move('prev'); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') own();
    else if (k === 'Home') { own(); setActive(step(-1, 1)); }
    else if (k === 'End') { own(); setActive(step(options.length, -1)); }
    else if (k === 'Enter' || k === ' ') { own(); if (enabled(active)) pick(active); else close(true); }
    else if (k.length === 1) {
      own();
      const now = Date.now(); typed = now - typedAt > 700 ? k.toLowerCase() : typed + k.toLowerCase(); typedAt = now;
      const from = typed.length === 1 ? active : active - 1;
      for (let n = 1; n <= options.length; n++) {
        const i = (from + n + options.length) % options.length;
        if (enabled(i) && options[i].label.toLowerCase().startsWith(typed)) { setActive(i); break; }
      }
    }
  });
  return b;
}
