import { takeReplayLink } from './account-service';
import type { ReplayDoc } from '../storage/replay-codec';
import type { ScreenRouter } from '../ui/router';
import type { TextKey } from '../i18n';

interface Deps {
  page: Pick<Location, 'href'>;
  history: Pick<History, 'replaceState'>;
  events: Pick<EventTarget, 'addEventListener'>;
  openShared(token: string): Promise<ReplayDoc | 'gone'>;
  open(doc: ReplayDoc): Promise<void> | void;
  prepare(): void;
  router: Pick<ScreenRouter, 'show'>;
  notify(key: TextKey): void;
}

/** Capture before boot navigation; fragment-only links use the same path after boot. */
export function bindReplayLinks(d: Deps): () => boolean {
  let initial = takeReplayLink(d.page, d.history), generation = 0;
  async function receive(token: string): Promise<void> {
    const current = ++generation;
    d.prepare();
    try {
      const doc = await d.openShared(token);
      if (current !== generation) return;
      if (doc === 'gone') {
        d.router.show('m-step1'); d.notify('screens.replays.gone');
      } else await d.open(doc);
    } catch {
      if (current !== generation) return;
      d.router.show('m-step1'); d.notify('screens.replayViewer.failed');
    }
  }
  d.events.addEventListener('hashchange', () => {
    const token = takeReplayLink(d.page, d.history);
    if (token !== null) { initial = null; void receive(token); }
  });
  return () => {
    if (initial === null) return false;
    const token = initial; initial = null; void receive(token); return true;
  };
}
