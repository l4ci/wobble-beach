import { weekendBonusAt } from '@wobble/shared';
import { t } from '../../i18n';
import { closeButton, closeLabel } from './close-button';
import { mountModalPopup } from './modal-popup';
import { eventRemaining } from './weekly-event-entry';

/**
 * The UTC weekend bonus on the home and play screens (#1968): a small tilted sticker button in `container` that opens
 * the details (what doubles, the days, the live countdown) as a modal popup over `popupHost`, the screen element.
 * The popup exists only while it is open, so a closed screen carries no second board title or close X.
 * Display only: the credited match award owns the bonus fixed at match start.
 */
export function mountWeekendBonus(container: HTMLElement, popupHost: HTMLElement, now: () => number, purist: () => boolean): { render(): void } {
  const popId = `${popupHost.id}-weekend-details`;
  let badge: HTMLButtonElement | null = null, badgeLabel = '';
  let open: { pop: HTMLElement; dispose(): void } | null = null;
  const write = (node: HTMLElement, text: string) => { if (node.textContent !== text) node.textContent = text; };

  function openDetails(opener: HTMLButtonElement): void {
    if (open) return;
    const pop = document.createElement('div');
    pop.className = 'modal-pop weekend-pop'; pop.id = popId; pop.hidden = true;
    pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-modal', 'true'); pop.setAttribute('aria-labelledby', `${popId}-title`);
    pop.innerHTML = `<section class="board narrow"><div class="ptitle"><h1 id="${popId}-title"></h1></div>
      <div class="board-body"><p class="weekend-rewards" data-weekend-rewards></p><p data-weekend-rule></p><p class="weekend-countdown" data-weekend-countdown></p></div>
      ${closeButton(`${popId}-close`, 'screens.common.close')}</section>`;
    popupHost.appendChild(pop);
    const popup = mountModalPopup({ pop, host: popupHost, opener, closeButton: pop.querySelector<HTMLElement>('.pclose')! });
    // Every close path (X, Escape, Back, backdrop, leaving the screen) hides the popup; then it goes.
    const closed = new MutationObserver(() => { if (pop.hidden) dispose(); });
    const dispose = (): void => { closed.disconnect(); popup.dispose(); pop.remove(); if (open?.pop === pop) open = null; };
    open = { pop, dispose };
    render();
    popup.open();
    closed.observe(pop, { attributes: true, attributeFilter: ['hidden'] });
  }

  function render(): void {
    const ms = now(), bonus = weekendBonusAt(ms);
    if (purist() || bonus.factor === 1 || bonus.endsAt === null) {
      // The bonus ended (or Purist): an open popup lost its reason, so it closes without moving the focus anywhere.
      open?.dispose(); badge?.remove(); badge = null; badgeLabel = '';
      return;
    }
    if (!badge) {
      const button = badge = document.createElement('button');
      button.type = 'button'; button.className = 'weekend-bonus'; button.id = `${popupHost.id}-weekend`;
      button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-expanded', 'false');
      button.addEventListener('click', () => openDetails(button));
      container.appendChild(button);
    }
    write(badge, t('screens.weekend.badge', { factor: bonus.factor }));
    const label = t('screens.weekend.open');
    if (label !== badgeLabel) badge.setAttribute('aria-label', badgeLabel = label);
    if (!open) return;
    for (const [selector, text] of [
      ['h1', t('screens.weekend.title')],
      ['[data-weekend-rewards]', t('screens.weekend.rewards', { factor: bonus.factor })],
      ['[data-weekend-rule]', t('screens.weekend.rule', { factor: bonus.factor })],
      ['[data-weekend-countdown]', eventRemaining(bonus.endsAt, ms)],
    ]) write(open.pop.querySelector<HTMLElement>(selector)!, text);
    write(closeLabel(open.pop.querySelector<HTMLElement>('.pclose')!), t('screens.common.close'));
  }
  // Both screen hosts live for the page lifetime. Keep an open screen's UTC
  // boundary and countdown current even when navigation triggers no render.
  container.ownerDocument?.defaultView?.setInterval(() => { if (container.isConnected) render(); }, 1000);
  return { render };
}
