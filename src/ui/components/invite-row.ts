import '../../styles/components/invite-row.css';
import { t, type TextKey } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { mountQrPopup } from './qr-popup';
import { toast } from './toast';

const ICONS = {
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V4h11v1"/>',
  qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM19 14v2M14 20h2M19 19v1"/>',
  share: '<path d="M12 15V4M8 7l4-4 4 4M5 12v8h14v-8"/>',
} as const;
const button = (id: string, icon: keyof typeof ICONS, label: TextKey, extra = ''): string =>
  `<button type="button" class="btn invite-btn" id="${id}" data-i18n-aria-label="${label}" data-i18n-title="${label}"${extra}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[icon]}</svg></button>`;

export interface InviteRowHandle {
  /** Follows the link: without one the buttons hide and the QR popup closes. Share shows only where the device can share. */
  update(): void;
  /** The row's screen is gone: the QR popup goes with it, without moving the focus. */
  close(): void;
}

/**
 * The one row of an invitation (#3249): a label (the room code, or what the link is) with the icon buttons Copy, QR code and Share.
 * There is no link field: a copy that fails shows the link in a toast, as the tournament does. `row` is the caller's element, shown
 * and hidden by the caller; `label` is trusted markup; `host` is the screen the QR popup covers. `id` prefixes `-copy`, `-qr-open`,
 * `-share`, `-invite-label` and the popup's ids.
 */
export function mountInviteRow(parts: { row: HTMLElement; host: HTMLElement; id: string; label: string; shareTitle: TextKey; link(): string | null }): InviteRowHandle {
  const { row, id } = parts;
  row.classList.add('invite-row');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-labelledby', `${id}-invite-label`);
  row.innerHTML = `<span class="invite-label" id="${id}-invite-label">${parts.label}</span><span class="invite-acts">`
    + button(`${id}-copy`, 'copy', 'online.status.copy')
    + button(`${id}-qr-open`, 'qr', 'online.qr.title', ' aria-haspopup="dialog" aria-expanded="false"')
    + button(`${id}-share`, 'share', 'online.status.share') + '</span>';
  applyI18n(row);
  const find = (suffix: string): HTMLElement => row.querySelector<HTMLElement>(`#${id}-${suffix}`)!;
  const copyButton = find('copy'), qrButton = find('qr-open'), share = find('share');
  const popup = mountQrPopup({ host: parts.host, opener: qrButton, id, title: 'online.qr.title', link: parts.link });
  async function copy(url: string): Promise<void> {
    try { await navigator.clipboard.writeText(url); toast(t('online.status.copied')); } catch { toast(url); }
  }
  copyButton.addEventListener('click', () => {
    const url = parts.link();
    if (url) void copy(url);
  });
  share.addEventListener('click', () => {
    const url = parts.link();
    if (!url) return;
    void (async () => {
      try { await navigator.share({ title: t(parts.shareTitle), url }); } catch (e) { if ((e as DOMException).name !== 'AbortError') await copy(url); }
    })();
  });
  return {
    update() {
      applyI18n(row);
      const url = parts.link();
      copyButton.hidden = qrButton.hidden = !url;
      share.hidden = !url || typeof navigator.share !== 'function';
      if (!url) popup.close();
    },
    close: () => { popup.close(); },
  };
}
