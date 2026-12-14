import { takeReplayLink } from './account-service';
import type { ReplayDoc } from '../storage/replay-codec';
import type { ScreenRouter } from '../ui/router';
import type { TextKey } from '../i18n';

interface Deps {
  page: Pick<Location, 'href'>;
  history: Pick<History, 'replaceState'> & Partial<Pick<History, 'state'>>;
  events?: Pick<EventTarget, 'addEventListener'>;
  openShared(token: string): Promise<ReplayDoc | 'gone'>;
  open(doc: ReplayDoc): Promise<void> | void;
  prepare(): void | boolean | Promise<void | boolean>;
  router: Pick<ScreenRouter, 'show'>;
  notify(key: TextKey): void;
}

/** Capture before boot navigation; fragment-only links use the same path after boot. */
export function bindReplayLinks(d: Deps) {
  let initial = takeReplayLink(d.page, d.history), generation = 0;
  async function receive(token: string): Promise<void> {
    const current = ++generation;
    try {
      const prepared = d.prepare();
      // Synchronous preparation must start its fetch in the same turn.
      const ready = prepared instanceof Promise ? await prepared : prepared;
      if (ready === false || current !== generation) return;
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
  function intake(): boolean {
    const token = takeReplayLink(d.page, d.history);
    if (token === null) return false;
    initial = null;
    void receive(token);
    return true;
  }
  d.events?.addEventListener('hashchange', intake);
  return Object.assign(() => {
    if (initial === null) return false;
    const token = initial; initial = null; void receive(token); return true;
  }, {
    intake,
    capture(): boolean {
      const token = takeReplayLink(d.page, d.history);
      if (token === null) return false;
      initial = token; generation++;
      return true;
    },
    /** A token captured at boot (or held by `capture`) still waits to open. */
    waiting(): boolean { return initial !== null; },
    // Keep a captured boot token available while an account link takes precedence.
    cancel(discardInitial = false): void { generation++; if (discardInitial) initial = null; },
  });
}
