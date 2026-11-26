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
}

/** One page-fullscreen boundary. The browser owns active state; nothing here changes the game or its input. */
export function createFullscreen(d: FullscreenDeps): FullscreenUi {
  const doc = d.document as PageDocument, root = doc.documentElement as PageElement;
  const standard = () => typeof root.requestFullscreen === 'function' && typeof doc.exitFullscreen === 'function';
  const supported = () => standard() ? doc.fullscreenEnabled === true
    : doc.webkitFullscreenEnabled === true && typeof root.webkitRequestFullscreen === 'function' && typeof doc.webkitExitFullscreen === 'function';
  const active = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
  let offered = false, pending = false;
  const listeners = new Set<() => void>();
  const changed = (): void => { for (const fn of listeners) fn(); };
  return {
    get supported() { return supported(); },
    get active() { return active(); },
    get offerDue() { return supported() && !active() && !offered && !d.settings.fullscreenOffered; },
    shown() {
      if (offered || d.settings.fullscreenOffered || !supported()) return;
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
        // Do not await storage, scheduling or anything else before the browser call: retain the click's activation.
        if (wanted) {
          if (standard()) await root.requestFullscreen();
          else await root.webkitRequestFullscreen!();
        } else if (standard()) await doc.exitFullscreen();
        else await doc.webkitExitFullscreen!();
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
