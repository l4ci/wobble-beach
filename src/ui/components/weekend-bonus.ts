import { weekendBonusAt } from '@wobble/shared';
import { eventRemaining } from './weekly-event-entry';

/** A display-only notice. The credited match award owns the bonus fixed at match start. */
export function mountWeekendBonus(host: HTMLElement, now: () => number, purist: () => boolean): { render(): void } {
  let notice: HTMLElement | null = null;
  return { render() {
    const ms = now(), bonus = weekendBonusAt(ms);
    if (purist() || bonus.factor === 1 || bonus.endsAt === null) { notice?.remove(); notice = null; return; }
    if (!notice) {
      notice = document.createElement('div'); notice.className = 'weekend-bonus';
      notice.innerHTML = `<strong>Weekend Bonus</strong><span>×${bonus.factor} XP + Gold</span><small data-weekend-countdown></small>`;
      host.appendChild(notice);
    }
    const countdown = notice.querySelector<HTMLElement>('[data-weekend-countdown]')!;
    const remaining = eventRemaining(bonus.endsAt, ms);
    if (countdown.textContent !== remaining) countdown.textContent = remaining;
  } };
}
