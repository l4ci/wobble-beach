import { readSafeAreaInsets } from '../dom';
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
let closeActive: (() => boolean) | null = null;

/** Back dismisses a help panel before leaving its screen or closing the surrounding dialog. */
export function dismissHelpTip(): boolean {
  return closeActive?.() ?? false;
}

/**
 * Verdrahtet Auslöser und Panel zum Hilfe-Tooltip. `inside` sagt, ob ein Klickziel zum Tooltip gehört (sonst Außenklick). `attach` hängt das Panel vor dem Öffnen ein.
 * `floating`: das Panel liegt fest über der Seite (`placeFloating`); bei Scrollen oder neuem Fenstermaß wird es neu gesetzt und schließt, sobald `place` false meldet.
 */
function bindTip(trigger: HTMLElement, panel: HTMLElement, inside: (n: Node) => boolean, hover: boolean, attach?: () => void, place?: () => boolean | void, floating = false): void {
  let state: TipState = CLOSED;
  const unbind = () => {
    document.removeEventListener('click', onDocClick); document.removeEventListener('keydown', onDocKey, true);
    if (floating) {
      document.removeEventListener('scroll', onMove, true); window.removeEventListener('resize', onMove);
      document.removeEventListener('animationend', onSettle, true); document.removeEventListener('transitionend', onSettle, true);
    }
  };
  const onMove = () => { if (!panel.isConnected) unbind(); else if (place?.() === false) send('outside-click'); };
  // Opened while a panel around it still lifts in (`panel-lift` scales it), the fixed panel was measured in the scaled frame: place it again once that ends.
  const onSettle = (ev: Event) => { if (ev.target instanceof Node && ev.target !== panel && ev.target.contains(panel)) onMove(); };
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
      document.addEventListener('click', onDocClick); document.addEventListener('keydown', onDocKey, true);
      if (floating) {
        document.addEventListener('scroll', onMove, { capture: true, passive: true }); window.addEventListener('resize', onMove);
        document.addEventListener('animationend', onSettle, true); document.addEventListener('transitionend', onSettle, true);
      }
    } else if (!state.open && was) { unbind(); if (closeActive === close) closeActive = null; }
  }
  function close(): boolean {
    const visible = trigger.isConnected && !trigger.closest('[hidden]');
    if (state.open) send('escape');
    return visible;
  }
  if (hover) {
    trigger.addEventListener('mouseenter', () => send('hover-in'));
    trigger.addEventListener('mouseleave', () => send('hover-out'));
  }
  // Enter/Leertaste lösen auf einem <button> nativ `click` aus: kein eigener keydown-Handler (sonst doppelt)
  trigger.addEventListener('click', ev => { ev.stopImmediatePropagation(); send('click'); });
}

function makePanel(): HTMLDivElement {
  const panel = document.createElement('div');
  panel.id = `helptip-${++seq}`; panel.className = 'helppanel'; panel.setAttribute('role', 'tooltip'); panel.hidden = true;
  return panel;
}

/** Baut Symbol-Button und Panel in `host`. Das Panel richtet sich an `host.closest('.row')` aus (position:relative, siehe controls.css) und schwebt über der Karte (`placeFloating`). */
export function mountHelpTip(host: HTMLElement, opts: { label: TextKey; text: TextKey }): HTMLElement {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'helpbtn'; btn.textContent = '?';
  const panel = makePanel(); panel.setAttribute('data-i18n', opts.text); panel.textContent = t(opts.text);
  btn.setAttribute('data-i18n-aria-label', opts.label); btn.setAttribute('aria-label', t(opts.label)); btn.setAttribute('aria-describedby', panel.id); btn.setAttribute('aria-expanded', 'false');
  host.append(btn, panel);
  bindTip(btn, panel, n => host.contains(n), true, undefined, () => placeFloating(panel), true);
  return panel;
}

/** Nächster Vorfahr, der seinen Inhalt beschneidet oder scrollt (sonst null): dort endet der Platz, den das Panel bevorzugt. */
function clipAncestor(el: HTMLElement): HTMLElement | null {
  for (let n: HTMLElement | null = el; n;) {
    const pos: string = getComputedStyle(n).position;
    if (pos === 'fixed') return null;
    // An absolutely placed box escapes the scrollers between it and its containing block, such as the shop header on the ribbon (#1238).
    const up: HTMLElement | null = pos === 'absolute' ? n.offsetParent as HTMLElement | null : n.parentElement;
    if (up && getComputedStyle(up).overflowY !== 'visible') return up;
    n = up;
  }
  return null;
}

/** Abstand zwischen Zeile und Panel, wie `top:calc(100% + 6px)` in controls.css. */
const TIP_GAP = 6;

/**
 * Setzt ein offenes Hilfe-Panel fest (position:fixed) an seine Zeile (`offsetParent`, die `.row`): so beschneidet die scrollende Karte es nicht
 * und es verlängert ihren Scrollbereich nicht (#1234). Breite und linke Kante bleiben die der CSS-Lage in der Zeile.
 * Meldet false, wenn die Zeile ganz aus der Karte gescrollt ist (dann schließt der Tooltip).
 * Es steht unter der Zeile, wenn es dort in Karte und Fenster passt, sonst über ihr, wenn es dort passt; passt es auf keiner Seite in die Karte,
 * gilt dasselbe für das Fenster allein, und passt es auch dort nirgends, nimmt es die Seite mit mehr Platz.
 */
function placeFloating(panel: HTMLElement): boolean {
  const s = panel.style;
  panel.classList.remove('up');
  // Messen in der CSS-Lage, nach oben verankert: Überstand nach oben verlängert keinen Scrollbereich.
  s.position = s.left = s.width = ''; s.top = 'auto'; s.bottom = '0';
  const row = panel.offsetParent as HTMLElement | null;
  if (!row) { s.top = s.bottom = ''; return false; }
  const box = panel.getBoundingClientRect(), r = row.getBoundingClientRect();
  const rowTop = r.top + row.clientTop, rowBottom = rowTop + row.clientHeight;
  const clip = clipAncestor(row)?.getBoundingClientRect();
  const safe = readSafeAreaInsets(), viewportBottom = window.innerHeight - safe.bottom;
  const floor = Math.min(viewportBottom, clip?.bottom ?? Infinity), ceiling = Math.max(safe.top, clip?.top ?? 0);
  const below = rowBottom + TIP_GAP, above = rowTop - TIP_GAP - box.height;
  const fits = (top: number, lo: number, hi: number) => top >= lo && top + box.height <= hi;
  const up = !fits(below, ceiling, floor) && (fits(above, ceiling, floor)
    || (!fits(below, safe.top, viewportBottom) && (fits(above, safe.top, viewportBottom) || rowTop - safe.top > viewportBottom - rowBottom)));
  panel.classList.toggle('up', up);
  s.position = 'fixed'; s.bottom = 'auto'; s.left = '0px'; s.top = '0px'; s.width = `${box.width}px`;
  const origin = panel.getBoundingClientRect();   // the fixed frame is not always the viewport (a transformed ancestor)
  s.left = `${box.left - origin.left}px`; s.top = `${(up ? above : below) - origin.top}px`;
  return rowBottom > ceiling && rowTop < floor;
}

/**
 * Wie `mountHelpTip`, aber mit fertigem Text für `label` und Markup (bereits maskiert) als Panel-Inhalt, z. B. Symbolzeilen in der Quest-Hilfe.
 * Das Panel schwebt wie bei `mountHelpTip` über der Karte (`placeFloating`).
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
  bindTip(btn, panel, n => host.contains(n), true, undefined, () => placeFloating(panel), true);
}

/**
 * Dasselbe Tooltip für einen nicht wählbaren Chip: Klick, Tipp oder Enter öffnet das Panel statt zu wählen.
 * Vor den Wähl-Handlern des Chips registrieren: der Tooltip-Handler hält sie ab. Das Panel hängt beim ersten Öffnen hinter dem Chip
 * und sitzt direkt am Chip (über ihm, sonst darunter), mit Pfeil auf den Chip und innerhalb des Viewports.
 * Bis dahin liefert `aria-description` die Erklärung, damit Hilfstechnik sie ohne Öffnen kennt.
 * A text getter plus refresh() keeps a language-dependent explanation current before and after the first opening.
 */
export function mountChipTip(chip: HTMLElement, text: string | (() => string)): { refresh(): void } {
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
    const gap = 10, margin = 8, safe = readSafeAreaInsets();
    const maxW = Math.min(280, window.innerWidth - safe.left - safe.right - 2 * margin);
    panel.style.maxWidth = `${maxW}px`;
    panel.style.left = `${chip.offsetLeft}px`; panel.style.top = 'auto';
    const host = chip.offsetParent as HTMLElement;
    panel.style.bottom = `${host.clientHeight - chip.offsetTop + gap}px`;
    panel.classList.remove('below');
    let r = panel.getBoundingClientRect();
    if (r.top < safe.top + margin) { // oben kein Platz: unter den Chip
      panel.classList.add('below'); panel.style.bottom = 'auto'; panel.style.top = `${chip.offsetTop + chip.offsetHeight + gap}px`;
      r = panel.getBoundingClientRect();
    }
    let dx = 0;
    if (r.right > window.innerWidth - safe.right - margin) dx = window.innerWidth - safe.right - margin - r.right;
    if (r.left + dx < safe.left + margin) dx = safe.left + margin - r.left;
    panel.style.left = `${chip.offsetLeft + dx}px`;
    const c = chip.getBoundingClientRect();
    panel.style.setProperty('--ax', `${Math.max(14, Math.min(panel.getBoundingClientRect().width - 14, c.left + c.width / 2 - (r.left + dx)))}px`);
  };
  bindTip(chip, panel, n => chip.contains(n) || panel.contains(n), false, attach, place);
  return { refresh };
}
