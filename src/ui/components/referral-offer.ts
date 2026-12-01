import { t } from '../../i18n';
import type { ReferralOfferUi } from '../contracts/referral-offer';
import { boardHtml } from './board';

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
  // A tap outside the board declines, as on the fullscreen offer (#1784 F6): press and release must both land on the dim.
  dialog.setAttribute('closedby', 'any');
  let pressedOnDim = false, releasedOnDim = false;
  dialog.addEventListener('pointerdown', event => { pressedOnDim = event.target === dialog; });
  dialog.addEventListener('pointerup', event => { releasedOnDim = event.target === dialog; });
  dialog.addEventListener('click', event => {
    if (pressedOnDim && releasedOnDim && event.target === dialog) answer(false);
    pressedOnDim = releasedOnDim = false;
  });
  dialog.setAttribute('aria-describedby', 'referral-offer-body');
  let origin: HTMLElement | null = null;
  const decline = dialog.querySelector<HTMLButtonElement>('#referral-decline')!;
  const accept = dialog.querySelector<HTMLButtonElement>('#referral-accept')!;
  function hide(): void {
    if (!dialog.open) return;
    dialog.close();
    if (origin?.isConnected) origin.focus({ preventScroll: true });
  }
  function answer(yes: boolean): void {
    if (!dialog.open) return;
    hide();
    dialog.dataset.offerState = yes ? 'accepted' : 'declined';
    if (yes) port.accept(); else port.decline();
  }
  decline.addEventListener('click', () => answer(false));
  accept.addEventListener('click', () => answer(true));
  dialog.addEventListener('cancel', event => { event.preventDefault(); answer(false); });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  function open(): void {
    const offer = port.offer;
    if (dialog.open || !offer) return;
    dialog.querySelector('#referral-offer-title')!.textContent = t('referral.offer.title');
    dialog.querySelector('#referral-offer-body')!.textContent = offer.name === null
      ? t('referral.offer.bodyNameless', { gold: offer.gold })
      : t('referral.offer.body', { name: offer.name, gold: offer.gold });
    decline.textContent = t('referral.offer.decline');
    accept.textContent = t('referral.offer.accept');
    origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    dialog.dataset.offerState = 'open';
    decline.focus();
  }
  return { open, hide, isOpen: () => dialog.open, get due() { return port.offer !== null; } };
}
