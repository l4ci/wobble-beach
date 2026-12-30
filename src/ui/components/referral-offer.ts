import { t } from '../../i18n';
import type { ReferralOfferUi } from '../contracts/referral-offer';
import { boardHtml } from './board';
import { nativeDialog } from './native-dialog';
import type { GainToast } from './toast';

/** The beach board on its native modal host, like the fullscreen offer (#1806); decline comes first, the safe first focus. */
const HTML = boardHtml({
  id: 'referral-offer', titleKey: 'referral.offer.title', size: 'narrow', modal: true,
  body: '<p id="referral-offer-body"></p>',
  foot: '<button type="button" id="referral-decline" data-i18n="referral.offer.decline"></button><button type="button" class="primary" id="referral-accept" data-i18n="referral.offer.accept"></button>',
});

/**
 * Mount once; the main menu owns when it can open. Accept stores the invite code through the port; the decline button,
 * Escape and a tap outside the board decline. `hide()` only steps back behind another dialog: the offer stays pending.
 */
export function mountReferralOffer(root: HTMLElement, port: ReferralOfferUi) {
  root.insertAdjacentHTML('beforeend', HTML);
  const dialog = root.lastElementChild as HTMLDialogElement;
  dialog.dataset.offerState = 'pending';
  const decline = dialog.querySelector<HTMLButtonElement>('#referral-decline')!;
  const accept = dialog.querySelector<HTMLButtonElement>('#referral-accept')!;
  // Escape and a tap outside the board answer no, as on the fullscreen offer (#1784 F6).
  const modal = nativeDialog(dialog, { dismiss: () => answer(false), dimTap: true });
  dialog.setAttribute('aria-describedby', 'referral-offer-body');
  const hide = (): void => modal.close();
  function answer(yes: boolean): void {
    if (!dialog.open) return;
    hide();
    dialog.dataset.offerState = yes ? 'accepted' : 'declined';
    if (yes) port.accept(); else port.decline();
  }
  decline.addEventListener('click', () => answer(false));
  accept.addEventListener('click', () => answer(true));
  function open(): void {
    const offer = port.offer;
    if (dialog.open || !offer) return;
    dialog.querySelector('#referral-offer-title')!.textContent = t('referral.offer.title');
    dialog.querySelector('#referral-offer-body')!.textContent = offer.name === null
      ? t('referral.offer.bodyNameless', { gold: offer.gold })
      : t('referral.offer.body', { name: offer.name, gold: offer.gold });
    decline.textContent = t('referral.offer.decline');
    accept.textContent = t('referral.offer.accept');
    modal.show(decline);
    dialog.dataset.offerState = 'open';
  }
  return { open, hide, isOpen: () => dialog.open, get due() { return port.offer !== null; } };
}

/** The reward toast at the next visit (`unseen` paid invitations); a tap opens the Friends screen. `show` hides it in Purist. */
export function referralRewardToast(unseen: number, open: () => void, show: () => boolean): GainToast {
  return { gain: 'achievement:people', title: t('referral.toast'), sub: t('referral.toastSub', { n: unseen }), action: { label: t('screens.common.noticeView'), run: open }, show };
}
