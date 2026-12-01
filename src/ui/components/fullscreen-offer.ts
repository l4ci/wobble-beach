import { t } from '../../i18n';
import { registry as marks } from '../../render/icons/mark-registry';
import type { FullscreenUi } from '../contracts/fullscreen';
import { boardHtml, setBoardTitle } from './board';
import { icon } from './icon';
import { toast } from './toast';

/** The beach board on its native modal host (#1721); decline comes first, so it is the safe first focus. */
const HTML = boardHtml({
  id: 'fullscreen-offer', titleKey: 'screens.fullscreen.title', size: 'narrow', modal: true,
  body: `<div class="fullscreen-offer-icon">${icon('mark:fullscreen', marks)}</div><p id="fullscreen-offer-body"></p>`,
  foot: '<button type="button" id="fullscreen-decline"></button><button type="button" class="primary" id="fullscreen-accept"></button>',
});

/** Mount once; the main menu owns when it can open. Native dialog traps focus and Escape declines. */
export function mountFullscreenOffer(root: HTMLElement, port: FullscreenUi) {
  root.insertAdjacentHTML('beforeend', HTML);
  const dialog = root.lastElementChild as HTMLDialogElement;
  dialog.dataset.offerState = 'pending';
  // A tap outside the board declines (#1784 F6). The host fills the viewport, so `closedby="any"` never sees a backdrop
  // tap here: the dim is the dialog's own box. Like the native light dismiss, press and release must both land on it.
  dialog.setAttribute('closedby', 'any');
  // A click on a press that starts or ends inside the board still targets the dialog (their common ancestor), so the
  // pointerdown and pointerup targets decide, not the click's.
  let pressedOnDim = false, releasedOnDim = false;
  dialog.addEventListener('pointerdown', event => { pressedOnDim = event.target === dialog; });
  dialog.addEventListener('pointerup', event => { releasedOnDim = event.target === dialog; });
  dialog.addEventListener('click', event => {
    if (pressedOnDim && releasedOnDim && event.target === dialog) close();
    pressedOnDim = releasedOnDim = false;
  });
  dialog.setAttribute('aria-describedby', 'fullscreen-offer-body');
  let origin: HTMLElement | null = null;
  const decline = dialog.querySelector<HTMLButtonElement>('#fullscreen-decline')!;
  const accept = dialog.querySelector<HTMLButtonElement>('#fullscreen-accept')!;
  function close(): void {
    if (!dialog.open) return;
    dialog.close();
    dialog.dataset.offerState = 'settled';
    if (origin?.isConnected) origin.focus({ preventScroll: true });
  }
  decline.addEventListener('click', close);
  accept.addEventListener('click', () => {
    if (!port.supported) return;
    // Do not await or defer the request: fullscreen requires the original user gesture.
    void port.setActive(true).then(ok => { if (!ok) toast(t('screens.fullscreen.failed')); }, () => toast(t('screens.fullscreen.failed')));
    close();
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  function open(): void {
    if (dialog.open) return;
    if (!port.offerDue || port.standalone || port.active) { dialog.dataset.offerState = 'settled'; return; }
    setBoardTitle(dialog, t(port.supported ? 'screens.fullscreen.title' : 'screens.settings.fullscreen'));
    dialog.querySelector('#fullscreen-offer-body')!.textContent = t(port.supported ? 'screens.fullscreen.body' : 'screens.fullscreen.homeHint');
    decline.textContent = t(port.supported ? 'screens.fullscreen.no' : 'screens.common.close');
    accept.hidden = !port.supported;
    accept.textContent = t('screens.fullscreen.yes');
    origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    dialog.dataset.offerState = 'open';
    port.shown();
    decline.focus();
  }
  return { open, close, isOpen: () => dialog.open };
}
