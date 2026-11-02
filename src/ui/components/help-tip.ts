import type { TextKey } from '../../i18n';
import { t } from '../../i18n';

/** Hilfe-Tooltip: Hover zeigt, Klick/Tipp hält offen (Touch), Escape/Außenklick/zweiter Klick schließt. */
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

/** Baut Symbol-Button und Panel in `host`. Das Panel richtet sich an `host.closest('.row')` aus (position:relative, siehe controls.css) und kippt nach oben, wenn unten kein Platz ist. */
export function mountHelpTip(host: HTMLElement, opts: { label: TextKey; text: TextKey }): void {
  const id = `helptip-${++seq}`;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'helpbtn'; btn.textContent = '?';
  btn.setAttribute('data-i18n-aria-label', opts.label); btn.setAttribute('aria-label', t(opts.label)); btn.setAttribute('aria-describedby', id); btn.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('div');
  panel.id = id; panel.className = 'helppanel'; panel.setAttribute('role', 'tooltip'); panel.hidden = true; panel.setAttribute('data-i18n', opts.text); panel.textContent = t(opts.text);
  host.append(btn, panel);

  let state: TipState = CLOSED;
  const onDocClick = (ev: Event) => { if (!host.contains(ev.target as Node)) send('outside-click'); };
  // stopPropagation: sonst springt der globale Escape-Handler (input/keyboard.ts) eine Menü-Ebene zurück
  const onDocKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); send('escape'); btn.focus(); } };
  function send(e: TipEvent): void {
    const was = state.open; state = nextTipState(state, e);
    panel.hidden = !state.open; btn.setAttribute('aria-expanded', String(state.open));
    if (state.open && !was) {
      panel.classList.remove('up');
      const r = panel.getBoundingClientRect();
      if (r.bottom > window.innerHeight && panel.getBoundingClientRect().height < r.top) panel.classList.add('up');
      document.addEventListener('click', onDocClick); document.addEventListener('keydown', onDocKey);
    } else if (!state.open && was) {
      document.removeEventListener('click', onDocClick); document.removeEventListener('keydown', onDocKey);
    }
  }
  btn.addEventListener('mouseenter', () => send('hover-in'));
  btn.addEventListener('mouseleave', () => send('hover-out'));
  // Enter/Leertaste lösen auf einem <button> nativ `click` aus: kein eigener keydown-Handler (sonst doppelt)
  btn.addEventListener('click', () => send('click'));
}
