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
/** Schließt den gerade offenen Tooltip: pro Seite ist höchstens einer offen (bindTip schluckt den Klick, der sonst als Außenklick schlösse). */
let closeActive: (() => void) | null = null;

/** Verdrahtet Auslöser und Panel zum Hilfe-Tooltip. `inside` sagt, ob ein Klickziel zum Tooltip gehört (sonst Außenklick). `attach` hängt das Panel vor dem Öffnen ein. */
function bindTip(trigger: HTMLElement, panel: HTMLElement, inside: (n: Node) => boolean, hover: boolean, attach?: () => void, place?: () => void): (e: TipEvent) => void {
  let state: TipState = CLOSED;
  const unbind = () => { document.removeEventListener('click', onDocClick); document.removeEventListener('keydown', onDocKey); };
  // Wurde das Panel durch ein Neuzeichnen entfernt, räumt der nächste Ereignisaufruf die Listener auf.
  const onDocClick = (ev: Event) => { if (!panel.isConnected) unbind(); else if (!inside(ev.target as Node)) send('outside-click'); };
  // stopPropagation: sonst springt der globale Escape-Handler (input/keyboard.ts) eine Menü-Ebene zurück
  const onDocKey = (ev: KeyboardEvent) => {
    if (!panel.isConnected) { unbind(); return; }
    if (ev.key === 'Escape') { ev.stopPropagation(); send('escape'); trigger.focus(); }
  };
  function send(e: TipEvent): void {
    attach?.();
    const was = state.open; state = nextTipState(state, e);
    panel.hidden = !state.open; trigger.setAttribute('aria-expanded', String(state.open));
    if (state.open && !was) {
      if (closeActive && closeActive !== close) closeActive();
      closeActive = close;
      if (place) place();
      else {
        panel.classList.remove('up');
        const r = panel.getBoundingClientRect();
        if (r.bottom > window.innerHeight && panel.getBoundingClientRect().height < r.top) panel.classList.add('up');
      }
      document.addEventListener('click', onDocClick); document.addEventListener('keydown', onDocKey);
    } else if (!state.open && was) { unbind(); if (closeActive === close) closeActive = null; }
  }
  function close(): void { if (state.open) send('escape'); }
  if (hover) {
    trigger.addEventListener('mouseenter', () => send('hover-in'));
    trigger.addEventListener('mouseleave', () => send('hover-out'));
  }
  // Enter/Leertaste lösen auf einem <button> nativ `click` aus: kein eigener keydown-Handler (sonst doppelt)
  trigger.addEventListener('click', ev => { ev.stopImmediatePropagation(); send('click'); });
  return send;
}

function makePanel(): HTMLDivElement {
  const panel = document.createElement('div');
  panel.id = `helptip-${++seq}`; panel.className = 'helppanel'; panel.setAttribute('role', 'tooltip'); panel.hidden = true;
  return panel;
}

/** Baut Symbol-Button und Panel in `host`. Das Panel richtet sich an `host.closest('.row')` aus (position:relative, siehe controls.css) und kippt nach oben, wenn unten kein Platz ist. */
export function mountHelpTip(host: HTMLElement, opts: { label: TextKey; text: TextKey }): void {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'helpbtn'; btn.textContent = '?';
  const panel = makePanel(); panel.setAttribute('data-i18n', opts.text); panel.textContent = t(opts.text);
  btn.setAttribute('data-i18n-aria-label', opts.label); btn.setAttribute('aria-label', t(opts.label)); btn.setAttribute('aria-describedby', panel.id); btn.setAttribute('aria-expanded', 'false');
  host.append(btn, panel);
  bindTip(btn, panel, n => host.contains(n), true);
}

/** Nächster Vorfahr, der seinen Inhalt beschneidet oder scrollt (sonst null): dort endet der sichtbare Platz eines absolut gesetzten Panels. */
function clipAncestor(el: HTMLElement): HTMLElement | null {
  for (let n = el.parentElement; n; n = n.parentElement) if (getComputedStyle(n).overflowY !== 'visible') return n;
  return null;
}

/** Opens the same tooltip from another place, such as a rarity badge (#1238): the caller stops the click, or it would count as an outside click. */
export interface RichHelpTip { send(e: Extract<TipEvent, 'hover-in' | 'hover-out' | 'click'>): void }

/**
 * Wie `mountHelpTip`, aber mit fertigem Text für `label` und Markup (bereits maskiert) als Panel-Inhalt, z. B. Symbolzeilen in der Quest-Hilfe.
 * Das Panel kippt nach oben, wenn es unten Fenster oder scrollende Karte überragt und oben Platz ist.
 * `caption` puts a visible word before the "?" (a wider button); the accessible name then starts with it.
 */
export function mountRichHelpTip(host: HTMLElement, opts: { label: string; html: string; caption?: string }): RichHelpTip {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = opts.caption ? 'helpbtn captioned' : 'helpbtn';
  if (opts.caption) { const word = document.createElement('span'); word.textContent = opts.caption; btn.append(word, '?'); }
  else btn.textContent = '?';
  const panel = makePanel(); panel.innerHTML = opts.html;
  btn.setAttribute('aria-label', opts.caption ? `${opts.caption}, ${opts.label}` : opts.label); btn.setAttribute('aria-describedby', panel.id); btn.setAttribute('aria-expanded', 'false');
  host.append(btn, panel);
  const place = () => {
    panel.classList.remove('up');
    const r = panel.getBoundingClientRect(), clip = clipAncestor(panel)?.getBoundingClientRect();
    const floor = Math.min(window.innerHeight, clip?.bottom ?? Infinity), ceiling = Math.max(0, clip?.top ?? 0);
    const rowTop = (panel.offsetParent ?? panel).getBoundingClientRect().top;
    if (r.bottom > floor && rowTop - r.height - 6 >= ceiling) panel.classList.add('up');
  };
  return { send: bindTip(btn, panel, n => host.contains(n), true, undefined, place) };
}

/**
 * Dasselbe Tooltip für einen nicht wählbaren Chip: Klick, Tipp oder Enter öffnet das Panel statt zu wählen.
 * Vor den Wähl-Handlern des Chips registrieren: der Tooltip-Handler hält sie ab. Das Panel hängt beim ersten Öffnen hinter dem Chip
 * und sitzt direkt am Chip (über ihm, sonst darunter), mit Pfeil auf den Chip und innerhalb des Viewports.
 * Bis dahin liefert `aria-description` die Erklärung, damit Hilfstechnik sie ohne Öffnen kennt.
 */
export function mountChipTip(chip: HTMLElement, text: string): void {
  const panel = makePanel(); panel.classList.add('chiptip'); panel.textContent = text;
  chip.setAttribute('aria-description', text); chip.setAttribute('aria-expanded', 'false');
  const attach = () => {
    if (panel.isConnected || !chip.parentElement) return;
    chip.parentElement.classList.add('tiphost'); chip.after(panel);
    chip.removeAttribute('aria-description'); chip.setAttribute('aria-describedby', panel.id);
  };
  const place = () => {
    const gap = 10, margin = 8;
    const maxW = Math.min(280, window.innerWidth - 2 * margin);
    panel.style.maxWidth = `${maxW}px`;
    panel.style.left = `${chip.offsetLeft}px`; panel.style.top = 'auto';
    const host = chip.offsetParent as HTMLElement;
    panel.style.bottom = `${host.clientHeight - chip.offsetTop + gap}px`;
    panel.classList.remove('below');
    let r = panel.getBoundingClientRect();
    if (r.top < margin) { // oben kein Platz: unter den Chip
      panel.classList.add('below'); panel.style.bottom = 'auto'; panel.style.top = `${chip.offsetTop + chip.offsetHeight + gap}px`;
      r = panel.getBoundingClientRect();
    }
    let dx = 0;
    if (r.right > window.innerWidth - margin) dx = window.innerWidth - margin - r.right;
    if (r.left + dx < margin) dx = margin - r.left;
    panel.style.left = `${chip.offsetLeft + dx}px`;
    const c = chip.getBoundingClientRect();
    panel.style.setProperty('--ax', `${Math.max(14, Math.min(panel.getBoundingClientRect().width - 14, c.left + c.width / 2 - (r.left + dx)))}px`);
  };
  bindTip(chip, panel, n => chip.contains(n) || panel.contains(n), false, attach, place);
}
