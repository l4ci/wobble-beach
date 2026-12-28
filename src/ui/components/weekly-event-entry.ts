import { sameEventPlaylist, weeklyEventAt, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { getLang, t, type TextKey } from '../../i18n';
import { diffKey, EVENT_ACTIONS, eventActionKey } from '../text-keys';
import { eventRuleInputs } from '../../config/weekly-event';
import { modeIcon } from './mode-icons';
import { mkChip } from './chips';
import { closeButton } from './close-button';
import { ruleChanges, rulePills } from './rule-pills';
import { mountModalPopup } from './modal-popup';
import { questSavingMark } from './quest-icons';
import type { WeeklyEventPorts } from '../contracts/weekly-event';

/** Whole minutes to the end, rounded up and never zero, as days, hours and minutes. */
function timeParts(endsAt: number, now: number): { days: number; hours: number; minutes: number } {
  const total = Math.max(1, Math.ceil((endsAt - now) / 60000)), hours = Math.floor(total / 60);
  return { days: Math.floor(hours / 24), hours: hours % 24, minutes: total % 60 };
}

/** Human units, never a second-by-second live announcement. */
export function eventRemaining(endsAt: number, now: number): string {
  const { days, hours, minutes } = timeParts(endsAt, now);
  return days ? t('event.remainingDays', { days, hours }) : hours ? t('event.remainingHours', { hours, minutes }) : t('event.remainingMinutes', { minutes });
}

/** The banner's short form (#1439): only the largest unit, so the event name and the countdown share one 48 px line. The popup keeps the full sentence. */
export function eventRemainingShort(endsAt: number, now: number): string {
  const { days, hours, minutes } = timeParts(endsAt, now);
  return days ? t('event.bannerDays', { days }) : hours ? t('event.bannerHours', { hours }) : t('event.bannerMinutes', { minutes });
}

/** The short time beside a clock (#2989), "2d 5h", "7h 37m" or "37m": the home strip and the weekend popup. */
export function eventTimeLeft(endsAt: number, now: number): string {
  const { days, hours, minutes } = timeParts(endsAt, now);
  return days ? t('event.shortDays', { days, hours }) : hours ? t('event.shortHours', { hours, minutes }) : t('event.shortMinutes', { minutes });
}

/** Clock and an empty slot for `eventTimeLeft`; `attr` names the slot. */
export const timeLeftHtml = (attr: string): string => `<span class="time-left">${questSavingMark()}<span ${attr}></span></span>`;

/** The one end time of the popup (#2822): weekday, date and time on the player's clock, in the format of the chosen language. */
export function eventEnds(endsAt: number): string {
  const end = new Date(endsAt), lang = getLang();
  return t('event.ends', { date: end.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' }), time: end.toLocaleTimeString(lang, { timeStyle: 'short' }) });
}

/** One sentence per special rule whose pill has no value to explain it (#2822). */
export function eventRuleNotes(r: WeeklyEventDescriptor['rules']): string {
  return [...(r.catchup ? [t('event.catchup')] : []), ...(r.speedup ? [t('event.speedup')] : [])].join(' · ');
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
  const pop = document.createElement('div'); pop.className = 'modal-pop event-pop'; pop.id = 'weekly-event-details'; pop.hidden = true;
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-modal', 'true'); pop.setAttribute('aria-labelledby', 'weekly-event-pop-title');
  pop.innerHTML = `<section class="event-board"><div class="event-ribbon"><span id="weekly-event-pop-title" data-event-label></span></div>
    ${closeButton('weekly-event-close', 'screens.common.close')}
    <div class="event-body" tabindex="0"><div class="event-head"><h3 data-event-name></h3><div class="rule-pills" data-event-pills></div></div><p data-event-notes></p><p class="event-quiet" data-event-format></p><p class="event-quiet" data-event-ends></p>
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
  let shownPills = '';
  function update(): void {
    write('[data-event-label]', t('event.title')); write('[data-event-name]', t(displayed.nameKey));
    const pills = rulePills(ruleChanges(eventRuleInputs(displayed, 'bot')));
    if (pills !== shownPills) q('[data-event-pills]').innerHTML = shownPills = pills;
    const notes = eventRuleNotes(displayed.rules);
    write('[data-event-notes]', notes); q('[data-event-notes]').hidden = !notes;
    write('[data-event-format]', t(displayed.rules.golden ? 'event.formatGolden' : 'event.format'));
    write('[data-event-countdown]', eventRemainingShort(displayed.endsAt, ports.now()));
    // The banner shows the short countdown; its accessible name keeps the full sentence, which no other text on the screen carries.
    const name = `${t(displayed.nameKey)}, ${eventRemaining(displayed.endsAt, ports.now())}`;
    if (q('#weekly-event-toggle').getAttribute('aria-label') !== name) q('#weekly-event-toggle').setAttribute('aria-label', name);
    write('[data-event-ends]', eventEnds(displayed.endsAt));
    write('[data-event-difficulty]', t('event.difficulty'));
    for (const level of [0, 1, 2]) {
      const button = q<HTMLButtonElement>(`[data-level="${level}"]`);
      const label = t(diffKey(level)); if (button.textContent !== label) button.textContent = label;
      button.classList.toggle('on', level === selectedLevel);
      button.setAttribute('aria-pressed', String(level === selectedLevel));
    }
    for (const action of EVENT_ACTIONS) write(`#weekly-event-${action}`, t(eventActionKey(action)));
    write('#weekly-event-close > .x-label', t('screens.common.close'));
    write('[data-event-status]', t(pending ? 'event.probing' : notice));
    const enabled = supported !== null && sameEventPlaylist(supported, displayed) && !pending;
    q<HTMLButtonElement>('#weekly-event-quick').disabled = !enabled; q<HTMLButtonElement>('#weekly-event-host').disabled = !enabled;
    const botClosed = ports.botBlocked?.() ?? null, bot = q<HTMLButtonElement>('#weekly-event-bot');
    bot.disabled = botClosed !== null; bot.title = botClosed ?? '';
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
      if (!sameEventPlaylist(result, requested) || !sameEventPlaylist(result, displayed) || (Object.keys(displayed.rules) as (keyof WeeklyEventDescriptor['rules'])[]).some(key => result.rules[key] !== displayed.rules[key])) { notice = 'event.changed'; }
      else { supported = result; notice = 'event.ready'; }
    } catch { if (disposed || token !== generation) return; notice = 'event.unavailable'; }
    pending = false; update();
  }
  const popup = mountModalPopup({ pop, host: popupHost, opener: q('#weekly-event-toggle'), closeButton: q('#weekly-event-close') });
  const close = popup.close;
  function open(): void {
    render();
    if (popup.open() && !supported && !pending) void probe();
  }
  q('#weekly-event-toggle').addEventListener('click', open);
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
  return { el, render, open, close, dispose() { disposed = true; generation++; popup.dispose(); el.remove(); pop.remove(); } };
}
