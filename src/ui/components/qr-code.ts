import { t } from '../../i18n';

/** The encoder and the drawing load on first use: no screen pays for them before a link is shown (#2586). */
let loaded: Promise<typeof import('./qr-svg')> | null = null;
const load = (): Promise<typeof import('./qr-svg')> => (loaded ??= import('./qr-svg'));

/** Starts loading the encoder; a screen calls it when it opens, so the first link draws without a wait. */
export function preloadQr(): void { void load().catch(() => { loaded = null; }); }

export interface QrCodeHandle {
  /** Draws the QR code of `link` into the host; null hides it. The host keeps `data-qr-link` (the encoded text) while it shows. */
  set(link: string | null): Promise<void>;
}

/**
 * One QR code of a link a person hands on: the room link, the invite link. The host is a block the screen places; it stays hidden
 * without a link, so the code is absent where no link shows (quick match search, a room without its code). A failure to load or to
 * encode leaves it hidden: Copy and Share still work.
 */
export function mountQrCode(host: HTMLElement): QrCodeHandle {
  let turn = 0, shown = '';
  const clear = (): void => { shown = ''; host.hidden = true; host.replaceChildren(); delete host.dataset.qrLink; };
  return {
    async set(link) {
      const mine = ++turn;
      if (link === null) { clear(); return; }
      const key = `${t('online.qr.label')}\n${link}`;
      if (key === shown) return;
      try {
        const { qrSvg } = await load();
        if (mine !== turn) return;
        host.innerHTML = qrSvg(link, t('online.qr.label'));
      } catch { loaded = null; if (mine === turn) clear(); return; }
      shown = key; host.dataset.qrLink = link; host.hidden = false;
    },
  };
}
