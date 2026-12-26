import { t } from '../../i18n';
import { esc } from '../dom';

/** Watching: the mark of everything about live matches (#2895). Decoration, the text beside it says what it is. */
export const EYE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8" fill="currentColor" stroke="none"/></svg>';

/** The eye with the number of spectators; the number has its own element, so a new one replaces the text alone. */
export const liveCount = (viewers: number): string => `<span class="live-count" role="img" aria-label="${esc(t('watch.viewers', { n: viewers }))}">${EYE_ICON}<b>${viewers}</b></span>`;

/** The score on a picture. The colon has its own element, so it can keep off the digits as it does on the court. */
export const liveScore = ([a, b]: readonly [number, number]): string => `${a}<i class="live-colon">:</i>${b}`;

/** Writes a new number into a `liveCount`. */
export function setLiveCount(el: HTMLElement, viewers: number): void {
  const label = t('watch.viewers', { n: viewers }), number = el.querySelector('b')!;
  if (number.textContent !== String(viewers)) number.textContent = String(viewers);
  if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
}
