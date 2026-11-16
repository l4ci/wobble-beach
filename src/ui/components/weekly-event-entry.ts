import { sameEventPlaylist, weeklyEventAt, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { getLang, t, textKey } from '../../i18n';
import { modeIcon } from './mode-icons';
import type { WeeklyEventPorts } from '../contracts/weekly-event';

/** Human units, never a second-by-second live announcement. */
export function eventRemaining(endsAt: number, now: number): string {
  const minutes = Math.max(1, Math.ceil((endsAt - now) / 60000));
  const hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  return days ? t('event.remainingDays', { days, hours: hours % 24 }) : hours ? t('event.remainingHours', { hours, minutes: minutes % 60 }) : t('event.remainingMinutes', { minutes });
}

/** Shared by the mode screen and catalog. Call render on foreground/boundary; dispose on unmount. */
export function mountWeeklyEventEntry(container: HTMLElement, ports: WeeklyEventPorts) {
  const el = document.createElement('section'); el.className = 'weekly-event';
  el.innerHTML = `<button type="button" id="weekly-event-toggle" aria-expanded="false" aria-controls="weekly-event-details"><span class="event-head">${modeIcon('weekly')}<span data-event-label></span></span><strong data-event-name></strong><span data-event-summary></span><span data-event-countdown></span></button>
    <div id="weekly-event-details" hidden><p data-event-rules></p><p data-event-reset></p>
    <fieldset><legend data-event-difficulty></legend><label><input type="radio" name="event-level" value="0"> <span data-level="0"></span></label><label><input type="radio" name="event-level" value="1" checked> <span data-level="1"></span></label><label><input type="radio" name="event-level" value="2"> <span data-level="2"></span></label></fieldset>
    <div class="event-actions"><button type="button" id="weekly-event-bot"></button><button type="button" id="weekly-event-quick" disabled></button><button type="button" id="weekly-event-host" disabled></button></div>
    <p role="status" data-event-status></p><button type="button" id="weekly-event-retry"></button></div>`;
  container.prepend(el);
  const q = <T extends HTMLElement = HTMLElement>(selector: string) => el.querySelector<T>(selector)!;
  const write = (selector: string, text: string) => { const node = q(selector); if (node.textContent !== text) node.textContent = text; };
  let displayed = weeklyEventAt(ports.now());
  let supported: WeeklyEventDescriptor | null = null;
  let pending = false, generation = 0, disposed = false;
  let notice = 'event.offline';
  function rules(event: WeeklyEventDescriptor, changedOnly: boolean): string {
    const r = event.rules;
    const modifiers = [(!changedOnly || r.gravity !== 1) ? t('event.gravity', { value: r.gravity }) : '', (!changedOnly || r.ball !== 1) ? t('event.ball', { value: r.ball }) : '', (!changedOnly || r.speed !== 1) ? t('event.speed', { value: r.speed }) : ''].filter(Boolean);
    if (!changedOnly) modifiers.push(t('event.format'));
    return modifiers.join(' · ');
  }
  function update(): void {
    write('[data-event-label]', t('event.title')); write('[data-event-name]', t(displayed.nameKey));
    write('[data-event-summary]', rules(displayed, true)); write('[data-event-rules]', rules(displayed, false));
    write('[data-event-countdown]', eventRemaining(displayed.endsAt, ports.now()));
    const date = new Date(displayed.endsAt);
    write('[data-event-reset]', t('event.reset', { utc: date.toISOString().replace('T', ' ').slice(0, 16), local: date.toLocaleString(getLang(), { timeZoneName: 'short' }) }));
    write('[data-event-difficulty]', t('event.difficulty'));
    for (const level of [0, 1, 2]) write(`[data-level="${level}"]`, t(textKey(`menu.diff.${level}`)));
    for (const action of ['bot', 'quick', 'host', 'retry']) write(`#weekly-event-${action}`, t(textKey(`event.${action}`)));
    write('[data-event-status]', t(textKey(pending ? 'event.probing' : notice)));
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
      if (!sameEventPlaylist(result, requested) || !sameEventPlaylist(result, displayed) || (['on', 'speed', 'sets', 'points', 'deuce', 'gravity', 'ball', 'touches'] as const).some(key => result.rules[key] !== displayed.rules[key])) { notice = 'event.changed'; }
      else { supported = result; notice = 'event.ready'; }
    } catch { if (disposed || token !== generation) return; notice = 'event.unavailable'; }
    pending = false; update();
  }
  function open(): void {
    render(); q('#weekly-event-details').hidden = false;
    q('#weekly-event-toggle').setAttribute('aria-expanded', 'true'); q('#weekly-event-toggle').focus();
  }
  q('#weekly-event-toggle').addEventListener('click', () => {
    const details = q('#weekly-event-details'); details.hidden = !details.hidden;
    q('#weekly-event-toggle').setAttribute('aria-expanded', String(!details.hidden));
    render(); if (!details.hidden && !supported && !pending) void probe();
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
    ports.startBot(captured, Number(q<HTMLInputElement>('input:checked').value));
  });
  for (const action of ['quick', 'host'] as const) q(`#weekly-event-${action}`).addEventListener('click', () => {
    const consent = activation ?? displayed; activation = null;
    const captured = supported; render(); if (sameEventPlaylist(consent, displayed) && captured && sameEventPlaylist(captured, displayed) && supported) ports[action](captured);
  });
  update();
  return { el, render, open, dispose() { disposed = true; generation++; el.remove(); } };
}
