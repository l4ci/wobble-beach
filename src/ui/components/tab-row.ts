import { uiSound } from '../../audio/ui-sounds';
import { menuZoom } from '../zoom';

export interface TabSpec {
  id: string; label: string; controls?: string; elId?: string;
  /** Quiet number after the word; 0 or none shows nothing. A new number keeps the buttons and the focus. */
  count?: number;
  /** The number is gold that waits to be collected: a coin stands before it (Goals). */
  gold?: boolean;
  /** SVG markup above the word, for a row of five tabs (decoration). */
  icon?: string;
}

interface TabState { row: HTMLElement; tabs: readonly TabSpec[]; onSelect: (id: string) => void; sig: string; buttons: HTMLElement[]; counts: HTMLElement[]; active: string }
const states = new WeakMap<HTMLElement, TabState>();

const signature = (tabs: readonly TabSpec[]): string => tabs.map(x => [x.id, x.label, x.controls ?? '', x.elId ?? '', x.icon ?? ''].join('\u0001')).join('\u0002');

/**
 * Segment-pill tab row (role="tablist"): full width, equal parts, the open one yellow (#3253). Safe to call again on every state change: when the
 * tabs are unchanged only the selection is repainted, so focus stays on the button the player
 * just used. Arrow keys, Home and End move selection and focus; only the active tab is in the
 * Tab cycle. The caller owns the state and calls `tabRow` again from `onSelect`.
 */
export function tabRow(el: HTMLElement, tabs: readonly TabSpec[], active: string, onSelect: (id: string) => void): void {
  const sig = signature(tabs);
  let state = states.get(el);
  if (state && state.sig === sig) { state.tabs = tabs; state.onSelect = onSelect; }
  else {
    state = { row: el, tabs, onSelect, sig, buttons: [], counts: [], active };
    states.set(el, state);
    el.className = tabs.some(x => x.icon) ? 'tabrow tabrow-icons' : 'tabrow';
    el.setAttribute('role', 'tablist');
    el.innerHTML = '';
    const live = state;
    live.buttons = tabs.map((spec, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('data-tab', spec.id);
      if (spec.icon) {
        const mark = document.createElement('span'), word = document.createElement('span');
        mark.className = 'tab-ico'; mark.setAttribute('aria-hidden', 'true'); mark.innerHTML = spec.icon; word.textContent = spec.label;
        b.appendChild(mark); b.appendChild(word);
      } else b.textContent = spec.label;
      if (spec.elId) b.id = spec.elId;
      if (spec.controls) b.setAttribute('aria-controls', spec.controls);
      b.addEventListener('click', () => select(live, spec.id));
      b.addEventListener('keydown', (e: KeyboardEvent) => {
        const n = live.tabs.length;
        const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
        if (to < 0) return;
        e.preventDefault(); select(live, live.tabs[to].id, true);
      });
      el.appendChild(b);
      return b;
    });
  }
  paint(state, active);
}

function paint(state: TabState, active: string): void {
  state.active = active;
  state.buttons.forEach((b, i) => {
    const on = state.tabs[i].id === active, n = state.tabs[i].count;
    let count = state.counts[i];
    // The space keeps the number apart from the word in the accessible name too.
    if (n && !count) { count = state.counts[i] = document.createElement('span'); count.className = state.tabs[i].gold ? 'tab-count tab-gold' : 'tab-count'; b.append(' ', count); }
    if (count) { count.hidden = !n; if (count.textContent !== String(n ?? 0)) count.textContent = String(n ?? 0); }
    b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
  });
}

/**
 * Shows another tab through `change` and keeps the bar where it stands on the screen (#3181). WebKit drops the scroll position of a card
 * that is as tall as its content whenever that height changes, so the position is set again. A bar that sticks can be used from any
 * scroll position: the area scrolls back to where the bar just begins to stick, and the new tab starts at its top. The arrow keys also
 * work on a bar that is scrolled out of view: it comes back to the nearest edge.
 */
function holdBar(row: HTMLElement, change: () => void): void {
  const area = row.closest<HTMLElement>('.cv, .board-body');
  if (!area) { change(); return; }
  const bar = row.closest<HTMLElement>('.tab-head') ?? row, zoom = menuZoom(area), top = (): number => bar.getBoundingClientRect().top;
  const view = area.getBoundingClientRect(), before = Math.max(view.top, Math.min(top(), view.bottom - bar.getBoundingClientRect().height));
  change();
  area.scrollTop += (top() - before) / zoom;
  for (let pass = 0; pass < 2; pass++) {   // twice: the end of its section can push a stuck bar up, and then the first pass stops short
    const stuck = top();
    bar.style.position = 'static';   // its place in the content
    const above = stuck - top();
    bar.style.position = '';
    if (above > 0) area.scrollTop -= above / zoom;
  }
}

function select(state: TabState, id: string, focus = false): void {
  const change = (): void => {
    paint(state, id);
    // The panel keeps space for a bar that sticks (`scroll-padding-top`), so a plain focus would scroll although the tab is in view.
    if (focus) state.buttons[state.tabs.findIndex(x => x.id === id)]?.focus({ preventScroll: true });
    state.onSelect(id);
  };
  // A tab change sounds by click and by arrow key alike (#2299); pressing the open tab again is only a press.
  if (id === state.active) { change(); return; }
  uiSound('tab');
  holdBar(state.row, change);
}
