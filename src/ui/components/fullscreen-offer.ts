import { t } from '../../i18n';
import type { FullscreenUi } from '../contracts/fullscreen';
import { toast } from './toast';

/** Mount once; the main menu owns when it can open. Native dialog traps focus and Escape declines. */
export function mountFullscreenOffer(root: HTMLElement, port: FullscreenUi) {
  const dialog = document.createElement('dialog');
  dialog.id = 'fullscreen-offer';
  dialog.dataset.offerState = 'pending';
  dialog.setAttribute('aria-labelledby', 'fullscreen-offer-title');
  dialog.setAttribute('aria-describedby', 'fullscreen-offer-body');
  dialog.innerHTML = '<h2 id="fullscreen-offer-title"></h2><p id="fullscreen-offer-body"></p><div class="navigation-leave-actions"><button type="button" class="btn" id="fullscreen-decline"></button><button type="button" class="btn primary" id="fullscreen-accept"></button></div>';
  root.append(dialog);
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
    dialog.querySelector('#fullscreen-offer-title')!.textContent = t(port.supported ? 'screens.fullscreen.title' : 'screens.settings.fullscreen');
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
