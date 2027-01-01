import { readSafeAreaInsets } from '../dom';
import { menuZoom } from '../zoom';
import type { TextKey } from '../../i18n';
import { t } from '../../i18n';
import { dismissStack } from '../dismiss-stack';

/** Help tooltip: hover shows it, click/tap keeps it open (touch), Escape/outside click/second click closes it. */
export interface TipState { open: boolean; sticky: boolean }
export type TipEvent = 'hover-in' | 'hover-out' | 'click' | 'outside-click' | 'escape' | 'key-enter-space';

const CLOSED: TipState = { open: false, sticky: false };

export function nextTipState(s: TipState, e: TipEvent): TipState {
  switch (e) {
    case 'hover-in': return s.sticky ? s : { open: true, sticky: false };
    case 'hover-out': return s.sticky ? s : CLOSED;
    case 'click': case 'key-enter-space': return s.sticky ? CLOSED : { open: true, sticky: true };
    case 'outside-click': case 'escape': return CLOSED;
  }
}

let seq = 0;

/**
 * Wires trigger and panel into a help tooltip. `inside` says whether a click target belongs to the tooltip (else outside click). `attach` mounts the panel before opening.
 * `floating`: the panel is fixed over the page (`placeFloating`); on scroll or window resize it is placed again and closes once `place` reports false.
 */
function bindTip(trigger: HTMLElement, panel: HTMLElement, inside: (n: Node) => boolean, hover: boolean, attach: (() => void) | undefined, place: () => boolean | void, floating = false): () => boolean {
  let state: TipState = CLOSED;
  let leaveStack: (() => void) | null = null;
  const unbind = () => {
    document.removeEventListener('click', onDocClick); document.removeEventListener('keydown', onDocKey, true);
    if (floating) {
      document.removeEventListener('scroll', onMove, true); window.removeEventListener('resize', onMove);
      document.removeEventListener('animationend', onSettle, true); document.removeEventListener('transitionend', onSettle, true);
    }
  };
  const onMove = (event?: Event) => {
    if (!panel.isConnected) { unbind(); return; }
    // Scrolling inside the filter leaves its anchor in place. Measuring it again clears
    // max-height temporarily and clamps scrollTop before the last switch can be tapped.
    if (event?.target === panel) return;
    if (place() === false) send('outside-click');
  };
  // Opened while a panel around it still lifts in (`panel-lift` scales it), the fixed panel was measured in the scaled frame: place it again once that ends.
  const onSettle = (ev: Event) => { if (ev.target instanceof Node && ev.target !== panel && ev.target.contains(panel)) onMove(); };
  // If a redraw removed the panel, the next event call cleans up the listeners.
  const onDocClick = (ev: Event) => { if (!panel.isConnected) unbind(); else if (!inside(ev.target as Node)) send('outside-click'); };
  // stopPropagation: otherwise the global Escape handler (input/keyboard.ts) goes one menu level back
  const onDocKey = (ev: KeyboardEvent) => {
    if (!panel.isConnected) { unbind(); return; }
    if (ev.key === 'Escape') { ev.stopPropagation(); send('escape'); trigger.focus(); }
  };
  function send(e: TipEvent): void {
    attach?.();
    const was = state.open; state = nextTipState(state, e);
    panel.hidden = !state.open; trigger.setAttribute('aria-expanded', String(state.open));
    if (state.open && !was) {
      // Back dismisses the tip before it leaves the screen or closes the dialog around it. At most one tip is open per page:
      // this push closes the other (bindTip swallows the click that would otherwise close it as an outside click).
      leaveStack = dismissStack.push({ kind: 'help-tip', seen, close });
      place();
      document.addEventListener('click', onDocClick); document.addEventListener('keydown', onDocKey, true);
      if (floating) {
        document.addEventListener('scroll', onMove, { capture: true, passive: true }); window.addEventListener('resize', onMove);
        document.addEventListener('animationend', onSettle, true); document.addEventListener('transitionend', onSettle, true);
      }
    } else if (!state.open && was) { unbind(); leaveStack?.(); leaveStack = null; }
  }
  function seen(): boolean { return trigger.isConnected && !trigger.closest('[hidden]'); }
  function close(): boolean {
    const visible = seen();
    if (state.open) send('escape');
    return visible;
  }
  if (hover) {
    trigger.addEventListener('mouseenter', () => send('hover-in'));
    trigger.addEventListener('mouseleave', () => send('hover-out'));
  }
  // Enter/Space fire a native `click` on a <button>: no own keydown handler (else it fires twice)
  trigger.addEventListener('click', ev => { ev.stopImmediatePropagation(); send('click'); });
  return close;
}

function makePanel(): HTMLDivElement {
  const panel = document.createElement('div');
  panel.id = `helptip-${++seq}`; panel.className = 'helppanel'; panel.setAttribute('role', 'tooltip'); panel.hidden = true;
  return panel;
}

/** Wires a button and panel inside `host` into a tooltip whose panel floats over the page (`placeFloating`). */
function bindFloatingTip(host: HTMLElement, btn: HTMLElement, panel: HTMLElement, hover: boolean): void {
  bindTip(btn, panel, n => host.contains(n), hover, undefined, () => placeFloating(panel), true);
}

/** Builds the icon button and panel in `host`. The panel aligns to `host.closest('.row')` (position:relative, see controls.css) and floats over the card (`placeFloating`). */
export function mountHelpTip(host: HTMLElement, opts: { label: TextKey; text: TextKey }): HTMLElement {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'helpbtn'; btn.textContent = '?';
  const panel = makePanel(); panel.setAttribute('data-i18n', opts.text); panel.textContent = t(opts.text);
  btn.setAttribute('data-i18n-aria-label', opts.label); btn.setAttribute('aria-label', t(opts.label)); btn.setAttribute('aria-describedby', panel.id); btn.setAttribute('aria-expanded', 'false');
  host.append(btn, panel);
  bindFloatingTip(host, btn, panel, true);
  return panel;
}

/** Nearest ancestor that clips or scrolls its content (else null): the space the panel prefers ends there. */
function clipAncestor(el: HTMLElement): HTMLElement | null {
  for (let n: HTMLElement | null = el; n;) {
    const pos: string = getComputedStyle(n).position;
    if (pos === 'fixed') return null;
    // An absolutely placed box escapes the scrollers between it and its containing block, such as the shop header on the ribbon (#1238).
    const up: HTMLElement | null = pos === 'absolute' ? n.offsetParent as HTMLElement | null : n.parentElement;
    // The setting card (#3074) only rounds its corners: the scrolling card around it bounds the tip.
    if (up && !up.matches('.menu-card') && getComputedStyle(up).overflowY !== 'visible') return up;
    n = up;
  }
  return null;
}

/** Gap between row and panel, as `top:calc(100% + 6px)` in controls.css. */
const TIP_GAP = 6;

/**
 * Pins an open help panel (position:fixed) to its row (`offsetParent`, the `.row`): so the scrolling card does not clip it
 * and it does not extend the card's scroll range (#1234). Width and left edge stay those of the CSS position in the row.
 * Reports false when the row is scrolled fully out of the card (then the tooltip closes).
 * It sits below the row if it fits there in card and window, else above it if it fits there; if it fits the card on neither side,
 * the same applies to the window alone, and if it fits nowhere there either, it takes the side with more space.
 */
function placeFloating(panel: HTMLElement): boolean {
  const s = panel.style;
  panel.classList.remove('up');
  // Measure in the CSS position, anchored at the top: overflow upward extends no scroll range.
  s.position = s.left = s.width = s.maxHeight = ''; s.top = 'auto'; s.bottom = '0';
  const row = panel.offsetParent as HTMLElement | null;
  if (!row) { s.top = s.bottom = ''; return false; }
  const box = panel.getBoundingClientRect(), r = row.getBoundingClientRect(), z = menuZoom(panel), gap = TIP_GAP * z;   // rects are in window pixels, style lengths are multiplied by the menu zoom (#2584)
  const rowTop = r.top + row.clientTop * z, rowBottom = rowTop + row.clientHeight * z;
  const clip = clipAncestor(row)?.getBoundingClientRect();
  const safe = readSafeAreaInsets(), viewportBottom = window.innerHeight - safe.bottom;
  const floor = Math.min(viewportBottom, clip?.bottom ?? Infinity), ceiling = Math.max(safe.top, clip?.top ?? 0);
  const below = rowBottom + gap, above = rowTop - gap - box.height;
  const fits = (top: number, lo: number, hi: number) => top >= lo && top + box.height <= hi;
  const up = !fits(below, ceiling, floor) && (fits(above, ceiling, floor)
    || (!fits(below, safe.top, viewportBottom) && (fits(above, safe.top, viewportBottom) || rowTop - safe.top > viewportBottom - rowBottom)));
  panel.classList.toggle('up', up);
  // A scrolling panel (the rarity filter) that fits on neither side takes the room on its side and scrolls inside it (#2607).
  let height = box.height;
  if (getComputedStyle(panel).overflowY !== 'visible') {
    const room = Math.max(96, up ? rowTop - gap - safe.top - 8 : viewportBottom - below - 8);
    if (height > room) { height = room; s.maxHeight = `${room / z}px`; }
  }
  s.position = 'fixed'; s.bottom = 'auto'; s.left = '0px'; s.top = '0px'; s.width = `${box.width / z}px`;
  const origin = panel.getBoundingClientRect();   // the fixed frame is not always the viewport (a transformed ancestor)
  s.left = `${(box.left - origin.left) / z}px`; s.top = `${((up ? rowTop - gap - height : below) - origin.top) / z}px`;
  return rowBottom > ceiling && rowTop < floor;
}

/**
 * Like `mountHelpTip`, but with ready text for `label` and markup (already escaped) as panel content, e.g. icon rows in the quest help.
 * The panel floats over the card as with `mountHelpTip` (`placeFloating`).
 * `caption` puts a visible word before the "?" (a wider button); the accessible name then starts with it.
 */
export function mountRichHelpTip(host: HTMLElement, opts: { label: string; html: string; caption?: string }): void {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = opts.caption ? 'helpbtn captioned' : 'helpbtn';
  if (opts.caption) { const word = document.createElement('span'); word.textContent = opts.caption; btn.append(word, '?'); }
  else btn.textContent = '?';
  const panel = makePanel(); panel.innerHTML = opts.html;
  btn.setAttribute('aria-label', opts.caption ? `${opts.caption}, ${opts.label}` : opts.label); btn.setAttribute('aria-describedby', panel.id); btn.setAttribute('aria-expanded', 'false');
  host.append(btn, panel);
  bindFloatingTip(host, btn, panel, true);
}

/**
 * The same tooltip for a chip that cannot be picked: click, tap or Enter opens the panel instead of picking.
 * Register before the chip's pick handlers: the tooltip handler stops them. On first opening the panel is mounted after the chip
 * and sits right at the chip (above it, else below), with an arrow at the chip and inside the viewport.
 * Until then `aria-description` gives the explanation, so assistive technology knows it without opening.
 * A text getter plus refresh() keeps a language-dependent explanation current before and after the first opening.
 */
export function mountChipTip(chip: HTMLElement, text: string | (() => string)): { refresh(): void; close(): void } {
  const panel = makePanel(); panel.classList.add('chiptip');
  let shownText: string | null = null;
  const refresh = () => {
    const value = typeof text === 'string' ? text : text();
    if (shownText === value) return;
    shownText = value; panel.textContent = value;
    if (!panel.isConnected) chip.setAttribute('aria-description', value);
  };
  refresh(); chip.setAttribute('aria-expanded', 'false');
  const attach = () => {
    refresh();
    if (panel.isConnected || !chip.parentElement) return;
    chip.parentElement.classList.add('tiphost'); chip.after(panel);
    chip.removeAttribute('aria-description'); chip.setAttribute('aria-describedby', panel.id);
  };
  const place = () => {
    const gap = 10, margin = 8, safe = readSafeAreaInsets(), z = menuZoom(panel);
    const maxW = Math.min(280, (window.innerWidth - safe.left - safe.right - 2 * margin) / z);
    panel.style.maxWidth = `${maxW}px`;
    panel.style.left = `${chip.offsetLeft}px`; panel.style.top = 'auto';
    const host = chip.offsetParent as HTMLElement;
    panel.style.bottom = `${host.clientHeight - chip.offsetTop + gap}px`;
    panel.classList.remove('below');
    let r = panel.getBoundingClientRect();
    if (r.top < safe.top + margin) { // no room above: below the chip
      panel.classList.add('below'); panel.style.bottom = 'auto'; panel.style.top = `${chip.offsetTop + chip.offsetHeight + gap}px`;
      r = panel.getBoundingClientRect();
    }
    let dx = 0;
    if (r.right > window.innerWidth - safe.right - margin) dx = window.innerWidth - safe.right - margin - r.right;
    if (r.left + dx < safe.left + margin) dx = safe.left + margin - r.left;
    panel.style.left = `${chip.offsetLeft + dx / z}px`;
    const c = chip.getBoundingClientRect();
    panel.style.setProperty('--ax', `${Math.max(14, Math.min(panel.getBoundingClientRect().width / z - 14, (c.left + c.width / 2 - (r.left + dx)) / z))}px`);
  };
  const close = bindTip(chip, panel, n => chip.contains(n) || panel.contains(n), false, attach, place);
  return { refresh, close: () => { close(); } };
}


/** A click-only filter panel using the same placement and dismissal as the help panels. */
export function mountFilterPanel(host: HTMLElement, label: string, html: string): HTMLElement {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'helpbtn captioned rarity-filter-trigger'; btn.textContent = label; btn.dataset.footIcon = 'filter'; btn.title = label;
  const panel = makePanel(); panel.classList.add('rarity-filter'); panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', label); panel.innerHTML = html;
  btn.setAttribute('aria-controls', panel.id); btn.setAttribute('aria-expanded', 'false');
  host.append(btn, panel);
  bindFloatingTip(host, btn, panel, false);
  return panel;
}
