import { sameEventPlaylist, weeklyEventAt, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { getLang, t, type TextKey } from '../../i18n';
import { diffKey, EVENT_ACTIONS, eventActionKey } from '../text-keys';
import { modeIcon } from './mode-icons';
import { mkChip } from './chips';
import type { WeeklyEventPorts } from '../contracts/weekly-event';

/** Human units, never a second-by-second live announcement. */
export function eventRemaining(endsAt: number, now: number): string {
  const minutes = Math.max(1, Math.ceil((endsAt - now) / 60000));
  const hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  return days ? t('event.remainingDays', { days, hours: hours % 24 }) : hours ? t('event.remainingHours', { hours, minutes: minutes % 60 }) : t('event.remainingMinutes', { minutes });
}

/** The banner's short form (#1439): only the largest unit, so the event name and the countdown share one 48 px line. The popup keeps the full sentence. */
export function eventRemainingShort(endsAt: number, now: number): string {
  const minutes = Math.max(1, Math.ceil((endsAt - now) / 60000));
  const hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  return days ? t('event.bannerDays', { days }) : hours ? t('event.bannerHours', { hours }) : t('event.bannerMinutes', { minutes });
}

/**
 * The weekly event on the play screen (#1115): a wide banner that opens the event details as a popup. The popup holds the
 * rules, the bot difficulty, the status line and the start buttons. Shared by the mode screen and the catalog.
 * `popupHost` is the screen element: the popup covers it, and every other child of it is inert while the popup is open.
 * Call render on foreground/boundary; dispose on unmount.
 */
export function mountWeeklyEventEntry(container: HTMLElement, ports: WeeklyEventPorts, popupHost: HTMLElement = container) {
  const el = document.createElement('section'); el.className = 'weekly-event';
  el.innerHTML = `<span class="event-badge" data-event-label></span><button type="button" id="weekly-event-toggle" aria-haspopup="dialog" aria-expanded="false" aria-controls="weekly-event-details">${modeIcon('weekly')}<span class="event-text"><strong data-event-name></strong><small data-event-countdown></small></span></button>`;
  const pop = document.createElement('div'); pop.className = 'event-pop'; pop.id = 'weekly-event-details'; pop.hidden = true;
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-modal', 'true'); pop.setAttribute('aria-labelledby', 'weekly-event-pop-title');
  pop.innerHTML = `<section class="event-board"><div class="event-ribbon"><span id="weekly-event-pop-title" data-event-label></span></div>
    <button type="button" class="event-close" id="weekly-event-close"></button>
    <div class="event-body" tabindex="0"><h3 data-event-name></h3><p data-event-rules></p><p class="event-reset" data-event-reset></p>
    <fieldset><legend data-event-difficulty></legend><div class="chips" data-event-levels></div></fieldset></div>
    <p class="event-status" role="status" data-event-status></p>
    <div class="event-foot"><button type="button" id="weekly-event-bot"></button><button type="button" id="weekly-event-quick" disabled></button><button type="button" id="weekly-event-host" disabled></button><button type="button" id="weekly-event-retry"></button></div></section>`;
  container.prepend(el); popupHost.append(pop);
  const q = <T extends HTMLElement = HTMLElement>(selector: string) => (el.querySelector<T>(selector) ?? pop.querySelector<T>(selector))!;
  const write = (selector: string, text: string) => { for (const node of [...el.querySelectorAll(selector), ...pop.querySelectorAll(selector)]) if (node.textContent !== text) node.textContent = text; };
  let selectedLevel = 1;
  // Use the shared chip atom without the generic picker's global settings-save hook.
  // Keep these buttons mounted: foreground/probe renders must preserve keyboard focus.
  for (const level of [0, 1, 2]) {
    const button = mkChip(t(diffKey(level)), () => { selectedLevel = level; update(); });
    button.type = 'button'; button.value = String(level); button.dataset.level = String(level);
    q('[data-event-levels]').append(button);
  }
  let displayed = weeklyEventAt(ports.now());
  let supported: WeeklyEventDescriptor | null = null;
  let pending = false, generation = 0, disposed = false;
  let notice: TextKey = 'event.offline';
  function rules(event: WeeklyEventDescriptor): string {
    const r = event.rules;
    const modifiers = (['net', 'bounce', 'blob'] as const).filter(k => r[k] !== 1).map(k => t(`event.${k}`, { value: r[k] }));
    return [t('event.gravity', { value: r.gravity }), t('event.ball', { value: r.ball }), t('event.speed', { value: r.speed }), ...modifiers, t('event.format')].join(' · ');
  }
  function update(): void {
    write('[data-event-label]', t('event.title')); write('[data-event-name]', t(displayed.nameKey));
    write('[data-event-rules]', rules(displayed));
    write('[data-event-countdown]', eventRemainingShort(displayed.endsAt, ports.now()));
    // The banner shows the short countdown; its accessible name keeps the full sentence, which no other text on the screen carries.
    const name = `${t(displayed.nameKey)}, ${eventRemaining(displayed.endsAt, ports.now())}`;
    if (q('#weekly-event-toggle').getAttribute('aria-label') !== name) q('#weekly-event-toggle').setAttribute('aria-label', name);
    const date = new Date(displayed.endsAt);
    write('[data-event-reset]', t('event.reset', { utc: date.toISOString().replace('T', ' ').slice(0, 16), local: date.toLocaleString(getLang(), { timeZoneName: 'short' }) }));
    write('[data-event-difficulty]', t('event.difficulty'));
    for (const level of [0, 1, 2]) {
      const button = q<HTMLButtonElement>(`[data-level="${level}"]`);
      const label = t(diffKey(level)); if (button.textContent !== label) button.textContent = label;
      button.classList.toggle('on', level === selectedLevel);
      button.setAttribute('aria-pressed', String(level === selectedLevel));
    }
    for (const action of EVENT_ACTIONS) write(`#weekly-event-${action}`, t(eventActionKey(action)));
    q('#weekly-event-close').setAttribute('aria-label', t('screens.common.close'));
    write('[data-event-status]', t(pending ? 'event.probing' : notice));
    const enabled = supported !== null && sameEventPlaylist(supported, displayed) && !pending;
    q<HTMLButtonElement>('#weekly-event-quick').disabled = !enabled; q<HTMLButtonElement>('#weekly-event-host').disabled = !enabled;
    q<HTMLButtonElement>('#weekly-event-retry').disabled = pending;
    q('#weekly-event-retry').hidden = enabled;
  }
  function render(): void {
    const current = weeklyEventAt(ports.now());
    if (!sameEventPlaylist(current, displayed)) {
      displayed = current; supported = null; pending = false; generation++; notice = 'event.changed';
    }
    update();
  }
  async function probe(): Promise<void> {
    render(); if (pending) return;
    const requested = displayed;
    const token = ++generation; pending = true; supported = null; update();
    try {
      const result = await ports.checkOnline();
      if (disposed || token !== generation) return;
      render();
      // A clock/server disagreement never silently launches a different preset.
      if (!sameEventPlaylist(result, requested) || !sameEventPlaylist(result, displayed) || (['on', 'speed', 'sets', 'points', 'deuce', 'gravity', 'ball', 'touches', 'net', 'bounce', 'blob'] as const).some(key => result.rules[key] !== displayed.rules[key])) { notice = 'event.changed'; }
      else { supported = result; notice = 'event.ready'; }
    } catch { if (disposed || token !== generation) return; notice = 'event.unavailable'; }
    pending = false; update();
  }
  /** Everything on the screen except the popup is inert while it is open: focus stays inside, the background takes no tap. */
  const background = () => [...popupHost.children].filter(child => child !== pop) as HTMLElement[];
  const isOpen = () => !pop.hidden;
  function open(): void {
    render(); if (isOpen()) return;
    for (const child of background()) child.inert = true;
    pop.hidden = false; q('#weekly-event-toggle').setAttribute('aria-expanded', 'true');
    q('#weekly-event-close').focus();
    if (!supported && !pending) void probe();
  }
  /** `restoreFocus` is false when the screen is left or a match starts: nothing there should take the focus. */
  function close(restoreFocus = true): void {
    if (!isOpen()) return;
    pop.hidden = true; for (const child of background()) child.inert = false;
    q('#weekly-event-toggle').setAttribute('aria-expanded', 'false'); if (restoreFocus) q('#weekly-event-toggle').focus();
  }
  // Back (Escape, gamepad B) reaches the popup as this event (ui/menu-nav.ts); leaving the screen closes it too, so a return shows it closed.
  pop.addEventListener('dialog-close', () => { close(); });
  const leaving = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { if (popupHost.hidden) close(false); });
  leaving?.observe(popupHost, { attributes: true, attributeFilter: ['hidden'] });
  q('#weekly-event-toggle').addEventListener('click', open);
  q('#weekly-event-close').addEventListener('click', () => { close(); });
  pop.addEventListener('click', e => { if (e.target === pop) close(); });
  pop.addEventListener('keydown', e => {
    // The popup owns the keyboard: nothing reaches the menu navigation behind it.
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const focusable = [...pop.querySelectorAll<HTMLElement>('button,input,[tabindex="0"]')].filter(node => !(node as HTMLButtonElement).disabled && !node.hidden && node.offsetParent !== null);
    const first = focusable[0], last = focusable[focusable.length - 1]; if (!first) return;
    const active = document.activeElement;
    if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  });
  q('#weekly-event-retry').addEventListener('click', () => { void probe(); });
  let activation: WeeklyEventDescriptor | null = null;
  for (const action of ['bot', 'quick', 'host']) {
    const button = q(`#weekly-event-${action}`);
    button.addEventListener('pointerdown', () => { activation = displayed; });
    button.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') activation = displayed; });
  }
  q('#weekly-event-bot').addEventListener('click', () => {
    const captured = activation ?? displayed; activation = null; render(); if (!sameEventPlaylist(captured, displayed)) return;
    close(false); ports.startBot(captured, selectedLevel);
  });
  for (const action of ['quick', 'host'] as const) q(`#weekly-event-${action}`).addEventListener('click', () => {
    const consent = activation ?? displayed; activation = null;
    const captured = supported; render(); if (sameEventPlaylist(consent, displayed) && captured && sameEventPlaylist(captured, displayed) && supported) { close(false); ports[action](captured); }
  });
  update();
  return { el, render, open, close, dispose() { disposed = true; generation++; leaving?.disconnect(); close(false); el.remove(); pop.remove(); } };
}
