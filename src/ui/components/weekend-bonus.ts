import { weekendBonusAt } from '@wobble/shared';
import { t } from '../../i18n';
import { eventRemaining } from './weekly-event-entry';

/** A display-only notice. The credited match award owns the bonus fixed at match start. */
export function mountWeekendBonus(host: HTMLElement, now: () => number, purist: () => boolean): { render(): void } {
  let notice: HTMLElement | null = null;
  function render(): void {
    const ms = now(), bonus = weekendBonusAt(ms);
    if (purist() || bonus.factor === 1 || bonus.endsAt === null) { notice?.remove(); notice = null; return; }
    if (!notice) {
      notice = document.createElement('div'); notice.className = 'weekend-bonus';
      notice.innerHTML = '<strong></strong><span></span><small data-weekend-countdown></small>';
      host.appendChild(notice);
    }
    for (const [selector, text] of [
      ['strong', t('screens.weekend.title')],
      ['span', t('screens.weekend.rewards', { factor: bonus.factor })],
      ['[data-weekend-countdown]', eventRemaining(bonus.endsAt, ms)],
    ]) {
      const node = notice.querySelector<HTMLElement>(selector)!;
      if (node.textContent !== text) node.textContent = text;
    }
  }
  // Both screen hosts live for the page lifetime. Keep an open screen's UTC
  // boundary and countdown current even when navigation triggers no render.
  host.ownerDocument?.defaultView?.setInterval(() => { if (host.isConnected) render(); }, 1000);
  return { render };
}
