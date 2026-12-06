import { t } from '../../i18n';
import { registry as marks } from '../../render/icons/mark-registry';
import type { FullscreenUi } from '../contracts/fullscreen';
import { boardHtml, setBoardTitle } from './board';
import { icon } from './icon';
import { nativeDialog } from './native-dialog';
import { holdToastPresentation, toast } from './toast';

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
  const decline = dialog.querySelector<HTMLButtonElement>('#fullscreen-decline')!;
  const accept = dialog.querySelector<HTMLButtonElement>('#fullscreen-accept')!;
  // Escape and a tap outside the board decline (#1784 F6).
  const modal = nativeDialog(dialog, { dismiss: close, dimTap: true });
  let releaseToasts: (() => void) | undefined;
  dialog.setAttribute('aria-describedby', 'fullscreen-offer-body');
  function close(): void {
    if (!dialog.open) return;
    modal.close();
    releaseToasts?.();
    releaseToasts = undefined;
    dialog.dataset.offerState = 'settled';
  }
  decline.addEventListener('click', close);
  accept.addEventListener('click', () => {
    if (!port.supported) return;
    // Do not await or defer the request: fullscreen requires the original user gesture.
    void port.setActive(true).then(ok => { if (!ok) toast(t('screens.fullscreen.failed')); }, () => toast(t('screens.fullscreen.failed')));
    close();
  });
  function open(): void {
    if (dialog.open) return;
    if (!port.offerDue || port.standalone || port.active) { dialog.dataset.offerState = 'settled'; return; }
    setBoardTitle(dialog, t(port.supported ? 'screens.fullscreen.title' : 'screens.settings.fullscreen'));
    dialog.querySelector('#fullscreen-offer-body')!.textContent = t(port.supported ? 'screens.fullscreen.body' : 'screens.fullscreen.homeHint');
    decline.textContent = t(port.supported ? 'screens.fullscreen.no' : 'screens.common.close');
    accept.hidden = !port.supported;
    accept.textContent = t('screens.fullscreen.yes');
    releaseToasts = holdToastPresentation();
    try { modal.show(decline); }
    catch (error) { releaseToasts(); releaseToasts = undefined; throw error; }
    dialog.dataset.offerState = 'open';
    port.shown();
  }
  return { open, close, isOpen: () => dialog.open };
}
