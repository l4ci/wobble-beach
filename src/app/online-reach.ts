import type { OnlineReach } from '../config/online-view';

/** The part of `window` the reach watch reads: the browser's network flag and its `online`/`offline` events. */
export interface ReachWindow {
  readonly navigator: { readonly onLine: boolean };
  addEventListener(type: 'online' | 'offline', listener: () => void): void;
}

export interface ReachPorts {
  /** Writes `OnlineView.reach` (`OnlineMatch.setReach`). */
  set(reach: OnlineReach): void;
  /** The reach changed outside a player action: the visible screens redraw. */
  changed(): void;
}

/**
 * The browser half of `OnlineView.reach`: `navigator.onLine === false` is `offline`. The `online` event clears any flag,
 * an unreachable server included, since a returning network is the moment to try again. The service sets `unreachable`.
 */
export function watchReach(w: ReachWindow, p: ReachPorts): { retry(): void } {
  const browser = (): OnlineReach => (w.navigator.onLine === false ? 'offline' : 'ok');
  if (browser() === 'offline') p.set('offline');
  w.addEventListener('online', () => { p.set('ok'); p.changed(); });
  w.addEventListener('offline', () => { p.set('offline'); p.changed(); });
  return { retry: () => { p.set(browser()); } };
}
