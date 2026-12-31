import { t, type TextKey } from '../../i18n';
import type { PushOfferView } from '../contracts/alerts';
import { applyI18n } from '../i18n-dom';
import { toast } from './toast';

const TITLE: Record<PushOfferView['reason'], TextKey> = { waiting: 'alerts.offer.waiting', request: 'alerts.offer.request' };
const ANSWER: Record<Exclude<PushOfferView['stage'], 'ask'>, TextKey> = { done: 'alerts.offer.done', later: 'alerts.offer.later', refused: 'alerts.offer.refused' };

export interface PushOfferHosts {
  /** The block of the waiting board the card follows. */
  waiting: HTMLElement;
  /** Where the card floats after a friend request. */
  floating: HTMLElement;
}

/** A tapped invite that is no longer there. */
export const sayInviteOver = (): void => { toast(t('alerts.inviteOver')); };
/** The room a returning host waited in (#3210). */
export const sayRoomGone = (): void => { toast(t('alerts.roomGone')); };

/** The offer of messages (#3210): one card, asked while waiting for a friend or after a friend request. Null takes it away. */
export function mountPushOffer(hosts: PushOfferHosts, answer: (yes: boolean) => void): { render(view: PushOfferView | null): void } {
  const card = document.createElement('section');
  card.id = 'push-offer';
  card.setAttribute('aria-labelledby', 'po-title');
  card.innerHTML = `<h2 id="po-title" role="status"></h2><p id="po-body" data-i18n="alerts.offer.body"></p>
    <div class="po-actions"><button class="btn" id="po-no" type="button" data-i18n="alerts.offer.no"></button><button class="btn primary" id="po-yes" type="button" data-i18n="alerts.offer.yes"></button></div>`;
  const part = (id: string): HTMLElement => card.querySelector<HTMLElement>('#' + id)!;
  part('po-no').addEventListener('click', () => answer(false));
  part('po-yes').addEventListener('click', () => answer(true));
  return {
    render(view) {
      if (!view) { card.remove(); return; }
      card.className = view.reason === 'waiting' ? 'po-card' : 'po-card po-float';
      const asking = view.stage === 'ask';
      part('po-title').setAttribute('data-i18n', view.stage === 'ask' ? TITLE[view.reason] : ANSWER[view.stage]);
      part('po-body').hidden = !asking;
      card.querySelector<HTMLElement>('.po-actions')!.hidden = !asking;
      if (view.reason === 'waiting') { if (card.previousElementSibling !== hosts.waiting) hosts.waiting.after(card); }
      else if (card.parentElement !== hosts.floating) hosts.floating.append(card);
      applyI18n(card);
    },
  };
}
