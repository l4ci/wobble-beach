import { uiSound } from '../../audio/ui-sounds';

export interface TabSpec { id: string; label: string; controls?: string; elId?: string }

interface TabState { tabs: readonly TabSpec[]; onSelect: (id: string) => void; sig: string; buttons: HTMLElement[]; active: string }
const states = new WeakMap<HTMLElement, TabState>();

const signature = (tabs: readonly TabSpec[]): string => tabs.map(x => [x.id, x.label, x.controls ?? '', x.elId ?? ''].join('\u0001')).join('\u0002');

/**
 * Segment-pill tab row (role="tablist"). Safe to call again on every state change: when the
 * tabs are unchanged only the selection is repainted, so focus stays on the button the player
 * just used. Arrow keys, Home and End move selection and focus; only the active tab is in the
 * Tab cycle. The caller owns the state and calls `tabRow` again from `onSelect`.
 */
export function tabRow(el: HTMLElement, tabs: readonly TabSpec[], active: string, onSelect: (id: string) => void): void {
  const sig = signature(tabs);
  let state = states.get(el);
  if (state && state.sig === sig) { state.tabs = tabs; state.onSelect = onSelect; }
  else {
    state = { tabs, onSelect, sig, buttons: [], active };
    states.set(el, state);
    el.className = 'tabrow';
    el.setAttribute('role', 'tablist');
    el.innerHTML = '';
    const live = state;
    live.buttons = tabs.map((spec, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('data-tab', spec.id); b.textContent = spec.label;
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
    const on = state.tabs[i].id === active;
    b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
  });
}

function select(state: TabState, id: string, focus = false): void {
  // A tab change sounds by click and by arrow key alike (#2299); pressing the open tab again is only a press.
  if (id !== state.active) {
    uiSound('tab');
    const panel = state.buttons[0]?.closest('.tab-head')?.parentElement;   // a fixed bar can be used from any scroll position; the new tab starts at its top
    if (panel) panel.scrollTop = 0;
  }
  paint(state, id);
  if (focus) state.buttons[state.tabs.findIndex(x => x.id === id)]?.focus();
  state.onSelect(id);
}
