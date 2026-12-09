import type { FullscreenUi } from '../ui/contracts/fullscreen';
import type { LockableSaveRepository } from '../storage/repository';
import { defaultSettings } from '../storage/settings-codec';

type PageElement = HTMLElement & { webkitRequestFullscreen?(): Promise<void> | void };
type PageDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?(): Promise<void> | void;
};
interface FullscreenDeps {
  document: Document;
  settings: { fullscreenOffered?: boolean };
  repository: LockableSaveRepository;
  /** A deferred room destination and its online session must finish before the automatic offer, and so must a new player's first match (#2160). */
  offerContext?(): { url: string; onlineFlow: boolean; firstMatch?: boolean };
}

const WEBKIT_FULLSCREEN_WAIT_MS = 5_000;

/** One page-fullscreen boundary. The browser owns active state; nothing here changes the game or its input. */
export function createFullscreen(d: FullscreenDeps): FullscreenUi {
  const doc = d.document as PageDocument, root = doc.documentElement as PageElement;
  const standard = () => typeof root.requestFullscreen === 'function' && typeof doc.exitFullscreen === 'function';
  const supported = () => standard() ? doc.fullscreenEnabled === true
    : doc.webkitFullscreenEnabled === true && typeof root.webkitRequestFullscreen === 'function' && typeof doc.webkitExitFullscreen === 'function';
  const active = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
  const standalone = (): boolean => {
    const browser = doc.defaultView;
    return browser?.matchMedia?.('(display-mode: standalone)').matches === true
      || browser?.matchMedia?.('(display-mode: fullscreen)').matches === true
      || (browser?.navigator as (Navigator & { standalone?: boolean }) | undefined)?.standalone === true;
  };
  let offered = false, pending = false;
  const offerDue = (): boolean => {
    const context = d.offerContext?.();
    const roomFlow = context && (new URL(context.url).searchParams.has('room') || context.onlineFlow);
    return !roomFlow && !context?.firstMatch && !standalone() && !active() && !offered && !d.settings.fullscreenOffered;
  };
  const listeners = new Set<() => void>();
  const changed = (): void => { for (const fn of listeners) fn(); };
  function changePrefixed(wanted: boolean, request: () => Promise<void> | void): Promise<boolean> {
    return new Promise(resolve => {
      let settled = false;
      const finish = (ok: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        doc.removeEventListener('webkitfullscreenchange', onChange);
        doc.removeEventListener('webkitfullscreenerror', onError);
        resolve(ok);
      };
      const onChange = (): void => finish(active() === wanted);
      const onError = (): void => finish(false);
      const timer = setTimeout(onError, WEBKIT_FULLSCREEN_WAIT_MS);
      doc.addEventListener('webkitfullscreenchange', onChange);
      doc.addEventListener('webkitfullscreenerror', onError);
      // Old WebKit returns void and publishes the element later. Listen before invoking it, still inside the click.
      try { void Promise.resolve(request()).catch(onError); }
      catch { onError(); }
    });
  }
  return {
    get supported() { return supported(); },
    get active() { return active(); },
    get standalone() { return standalone(); },
    get offerDue() { return offerDue(); },
    shown() {
      if (!offerDue()) return;
      offered = true;
      d.settings.fullscreenOffered = true;
      // A menu visit must not save live match-resolved devices, colours or tournament drafts.
      void d.repository.withWriteLock(async writer => {
        const settings = await writer.loadSettings() ?? defaultSettings();
        const players = await writer.loadTourPlayers() ?? [];
        await writer.saveSettings({ ...settings, fullscreenOffered: true }, players);
      }).catch(() => {}); // denied device storage still keeps the page-session latch
    },
    async setActive(wanted) {
      if (!supported() || pending) return false;
      if (wanted === active()) return true;
      pending = true;
      try {
        if (!standard()) return await changePrefixed(wanted, () => wanted ? root.webkitRequestFullscreen!() : doc.webkitExitFullscreen!());
        // Do not await storage, scheduling or anything else before the browser call: retain the click's activation.
        if (wanted) await root.requestFullscreen();
        else await doc.exitFullscreen();
        return active() === wanted;
      } catch { return false; }
      finally { pending = false; changed(); }
    },
    subscribe(listener) {
      if (!listeners.size) {
        doc.addEventListener('fullscreenchange', changed);
        doc.addEventListener('webkitfullscreenchange', changed);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          doc.removeEventListener('fullscreenchange', changed);
          doc.removeEventListener('webkitfullscreenchange', changed);
        }
      };
    },
  };
}
