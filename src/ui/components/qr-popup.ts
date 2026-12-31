import type { TextKey } from '../../i18n';
import { closeButton } from './close-button';
import { mountModalPopup } from './modal-popup';
import { mountQrCode } from './qr-code';

export interface QrPopupHandle {
  /** Closes the popup without moving the focus: its screen or its link is gone. */
  close(): void;
}

/**
 * The QR code of a link behind a button (#2586, #3180): the team room and the Invite tab. The popup is added to `host`, which is
 * inert around it while it is open. `opener` carries `aria-haspopup="dialog"`; `link` is read on each open. `id` prefixes
 * `-pop`, `-qr`, `-pop-title` and `-pop-close`; `title` is the key of the popup's title.
 */
export function mountQrPopup(parts: { host: HTMLElement; opener: HTMLElement; id: string; title: TextKey; link(): string | null }): QrPopupHandle {
  const { host, opener, id } = parts;
  host.insertAdjacentHTML('beforeend', `<div class="modal-pop qr-pop" id="${id}-pop" role="dialog" aria-modal="true" aria-labelledby="${id}-pop-title" hidden>
  <section class="board narrow"><div class="ptitle"><h1 id="${id}-pop-title" data-i18n="${parts.title}"></h1></div>
  <div class="board-body"><div class="qr" id="${id}-qr" hidden></div></div>${closeButton(`${id}-pop-close`, 'screens.common.close')}</section></div>`);
  const find = (suffix: string): HTMLElement => host.querySelector<HTMLElement>(`#${id}-${suffix}`)!;
  const popup = mountModalPopup({ pop: find('pop'), host, opener, closeButton: find('pop-close') }), qr = mountQrCode(find('qr'));
  opener.addEventListener('click', () => { void qr.set(parts.link()); popup.open(); });
  return { close: () => { popup.close(false); } };
}
