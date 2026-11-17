import { runAfterPick } from './chips';

export interface DropdownOption<T> { value: T; label: string; disabled?: boolean }
export interface DropdownOptions { labelledBy?: string; ariaLabel?: string; disabled?: boolean }

const CARET = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6l4.5 4.5L12.5 6"/></svg>';
const MARGIN = 8;
let uid = 0;
let closeOpen: (() => void) | null = null;

/**
 * One select-only combobox (WAI-ARIA: role="combobox" button + role="listbox" popup) for a setting with
 * too many values for chips. The host is rebuilt on every call. Keyboard: Enter, Space, ArrowDown and
 * ArrowUp open; arrows, Home, End and typing a letter move; Enter or Space picks; Escape and Tab close
 * (Escape does not reach the menu's own Escape handler); focus stays on the button. The list is fixed
 * to the viewport, opens below or above the button, and scrolls when the space is short. A pick calls
 * `onPick` and then runs the chips' after-pick hook (save settings, redraw the view).
 */
export function dropdown<const T>(el: HTMLElement, options: readonly DropdownOption<T>[], value: unknown, onPick: (v: T) => void, opts: DropdownOptions = {}): HTMLButtonElement {
  closeOpen?.();
  el.innerHTML = '';
  const id = `dd${++uid}`;
  const wrap = document.createElement('span'); wrap.className = 'dd';
  const b = document.createElement('button'); b.type = 'button'; b.className = 'dd-btn';
  b.setAttribute('role', 'combobox'); b.setAttribute('aria-haspopup', 'listbox'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', `${id}-list`);
  if (opts.labelledBy) b.setAttribute('aria-labelledby', `${opts.labelledBy} ${id}-val`);
  else if (opts.ariaLabel) b.setAttribute('aria-label', opts.ariaLabel);
  const val = document.createElement('span'); val.className = 'dd-val'; val.id = `${id}-val`;
  const caret = document.createElement('span'); caret.className = 'dd-caret'; caret.innerHTML = CARET;
  b.append(val, caret);
  const list = document.createElement('ul'); list.className = 'dd-list'; list.id = `${id}-list`; list.setAttribute('role', 'listbox'); list.hidden = true; list.tabIndex = -1;
  if (opts.labelledBy) list.setAttribute('aria-labelledby', opts.labelledBy); else if (opts.ariaLabel) list.setAttribute('aria-label', opts.ariaLabel);
  list.addEventListener('pointerdown', e => e.preventDefault());   // keep focus on the button, also on the scroll bar
  const items = options.map((o, i) => {
    const li = document.createElement('li'); li.className = 'dd-opt'; li.id = `${id}-o${i}`; li.setAttribute('role', 'option'); li.textContent = o.label; li.title = o.label;
    if (o.disabled) li.setAttribute('aria-disabled', 'true');
    li.addEventListener('click', () => { if (!o.disabled) pick(i); });
    list.append(li);
    return li;
  });
  let selected = -1;
  const mark = (i: number): void => {
    selected = i; val.textContent = i >= 0 ? options[i].label : '';
    items.forEach((li, k) => li.setAttribute('aria-selected', k === i ? 'true' : 'false'));
  };
  mark(options.findIndex(o => o.value === value));
  wrap.append(b, list); el.append(wrap);
  if (opts.disabled) { b.disabled = true; return b; }

  let active = -1, typed = '', typedAt = 0;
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
    const r = b.getBoundingClientRect(), vh = window.innerHeight, vw = window.innerWidth;
    const below = vh - r.bottom - MARGIN, above = r.top - MARGIN;
    const up = below < Math.min(list.scrollHeight, 220) && above > below;
    const room = Math.max(96, up ? above : below);
    const width = Math.min(Math.max(r.width, 160), vw - 2 * MARGIN);
    const left = Math.max(MARGIN, Math.min(r.left, vw - MARGIN - width));
    Object.assign(list.style, { left: `${left}px`, width: `${width}px`, maxHeight: `${room}px`, top: up ? '' : `${r.bottom + 4}px`, bottom: up ? `${vh - r.top + 4}px` : '' });
    list.classList.toggle('up', up);
  };
  const onOutside = (e: Event): void => { if (!wrap.contains(e.target as Node)) close(false); };
  const onMove = (): void => { if (isOpen()) place(); };
  function open(): void {
    if (isOpen()) return;
    closeOpen?.();
    list.hidden = false; b.setAttribute('aria-expanded', 'true'); wrap.classList.add('open');
    place();
    setActive(enabled(selected) ? selected : step(-1, 1));
    document.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('resize', onMove); document.addEventListener('scroll', onMove, true);
    closeOpen = () => close(false);
  }
  function close(refocus: boolean): void {
    if (!isOpen()) return;
    list.hidden = true; b.setAttribute('aria-expanded', 'false'); wrap.classList.remove('open'); setActive(-1);
    document.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('resize', onMove); document.removeEventListener('scroll', onMove, true);
    if (closeOpen) closeOpen = null;
    if (refocus) b.focus();
  }
  function pick(i: number): void {
    close(true);
    mark(i); onPick(options[i].value); runAfterPick(el);
  }
  b.addEventListener('click', () => { if (isOpen()) close(true); else open(); });
  b.addEventListener('keyup', (e: KeyboardEvent) => { if (e.key === ' ') e.preventDefault(); });   // no native click after a Space handled on keydown
  b.addEventListener('blur', () => close(false));
  b.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key;
    if (!isOpen()) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') { e.preventDefault(); open(); }
      return;
    }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (k === 'Tab') close(false);
    else if (k === 'ArrowDown') { e.preventDefault(); setActive(step(active, 1)); }
    else if (k === 'ArrowUp') { e.preventDefault(); setActive(step(active, -1)); }
    else if (k === 'Home') { e.preventDefault(); setActive(step(-1, 1)); }
    else if (k === 'End') { e.preventDefault(); setActive(step(options.length, -1)); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); if (enabled(active)) pick(active); else close(true); }
    else if (k.length === 1) {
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
