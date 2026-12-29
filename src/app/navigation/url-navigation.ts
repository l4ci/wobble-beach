import { getLang } from '../../i18n';
import { languageFromPath, languagePath } from '../language';
import type { Lang } from '../../i18n';

export type NavigationSource = 'initial' | 'history';
interface NavigationDeps {
  location: Pick<Location, 'href'>;
  history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>;
  /** Runs under history-write suppression; false means an account link handled this intake. */
  beforeIntake?(url: URL, source: NavigationSource): boolean;
  /** The screen adapter owns guards and calls existing screen actions. */
  apply(url: URL, source: NavigationSource): void;
  route(): string;
  language(lang: Lang): void;
  identity?(): number | string | null;
  requiresLeave?(url: URL): boolean;
  pause?(): void;
  confirmLeave?(resolve: (leave: boolean) => void): void;
  leave?(): void;
  /** A screen Back is about to walk history; the step lands in a later popstate task. */
  traverse?(): void;
}
interface Entry { v: 1; index: number; identity?: number | string | null }
interface Destination { url: URL; index: number | null }
interface Departure { id: number; target: Destination; accepted: boolean }
const entry = (state: unknown): Entry | null => {
  if (!state || typeof state !== 'object' || !('wbNav' in state)) return null;
  const value = state.wbNav;
  return value && typeof value === 'object' && 'v' in value && value.v === 1 && 'index' in value && Number.isSafeInteger(value.index) ? value as Entry : null;
};

/** History ownership stays here; screen rendering never writes history during intake. */
export function createUrlNavigation(d: NavigationDeps) {
  const origin = new URL(d.location.href).origin;
  let active = false, applying = false, index = 0, last = '';
  let scheduled = false, restoring = false, transaction = 0;
  let currentState: unknown = null;
  // Only route names, in memory: a screen Back may skip sibling tabs while
  // native Back/Forward continues to visit every distinct destination.
  const routes = new Map<number, string>();
  let pending: Departure | null = null;
  let authorized: Destination | null = null;
  const address = (u: URL) => `${u.pathname}${u.search}${u.hash}`;
  const same = (a: Destination, b: Destination) => a.index === b.index && address(a.url) === address(b.url);
  function suppressed(action: () => void): void {
    const previous = applying;
    applying = true;
    try { action(); } finally { applying = previous; }
  }
  function write(replace: boolean): void {
    if (!active || applying || pending || restoring || authorized) return;
    const u = new URL(d.location.href);
    u.pathname = languagePath(u.pathname, getLang());
    u.hash = d.route();
    const next = address(u);
    if (!replace && next === last) return;
    if (!replace) {
      index++;
      for (const known of routes.keys()) if (known >= index) routes.delete(known);
    }
    const previous = d.history.state;
    const state = { ...(previous && typeof previous === 'object' ? previous : {}), wbNav: { v: 1, index, ...(d.identity ? { identity: d.identity() } : {}) } };
    d.history[replace ? 'replaceState' : 'pushState'](state, '', next);
    last = next;
    currentState = state;
    routes.set(index, d.route().replace(/^#/, ''));
  }
  function applyDestination(url: URL, source: NavigationSource, applyLanguage = false): void {
    suppressed(() => {
      // Only document entry chooses a visit language. History and deferred route
      // continuation may carry paths from before the user's latest selection.
      const lang = applyLanguage ? languageFromPath(url.pathname) : null;
      if (lang) d.language(lang);
      d.apply(url, source);
    });
    index = entry(d.history.state)?.index ?? index;
    write(true);
  }
  function completeDeparture(): void {
    if (!pending?.accepted || restoring) return;
    const target = pending.target;
    pending = null;
    if (target.index !== null && target.index !== index) {
      authorized = target;
      d.history.go(target.index - index);
    } else {
      // Hash edits have no owned traversal target. Replace the restored paused route.
      d.history.replaceState(currentState, '', address(target.url));
      applyDestination(target.url, 'history');
    }
  }
  function restore(target: Destination): void {
    if (target.index !== null && target.index !== index) {
      if (!restoring) {
        restoring = true;
        d.history.go(index - target.index);
      }
    } else {
      // A hash edit can supersede a queued traversal; the owned snapshot wins.
      d.history.replaceState(currentState, '', last);
      restoring = false;
    }
    completeDeparture();
  }
  function requestDeparture(target: Destination): void {
    if (pending) { pending.target = target; restore(target); return; }
    const id = ++transaction;
    pending = { id, target, accepted: false };
    suppressed(() => d.pause?.());
    restore(target);
    d.confirmLeave?.(leave => {
      if (pending?.id !== id || pending.accepted) return;
      if (!leave) { pending = null; write(true); return; }
      pending.accepted = true;
      suppressed(() => d.leave?.());
      completeDeparture();
    });
  }
  function intake(source: NavigationSource, applyLanguage = false): void {
    let url = new URL(d.location.href);
    // Cross-document exits belong to the browser and its existing connection-loss behavior.
    if (url.origin !== origin) return;
    const unowned = source === 'history' && entry(d.history.state) === null;
    let handled = false;
    suppressed(() => { handled = d.beforeIntake?.(url, source) === false; });
    // Account consumption may have scrubbed query/hash and replaced history state.
    url = new URL(d.location.href);
    if (handled) {
      pending = null; authorized = null; restoring = false;
      index = entry(d.history.state)?.index ?? (unowned ? index + 1 : index);
      write(true);
      return;
    }
    const target: Destination = { url, index: entry(d.history.state)?.index ?? null };
    if (source === 'history') {
      if (address(url) === last && target.index === index) {
        if (restoring) {
          restoring = false;
          if (pending) completeDeparture();
          else write(true); // Stay may have resolved while restoration was still queued.
        }
        return;
      }
      const permitted = authorized !== null && same(target, authorized);
      authorized = null;
      if (!permitted && (pending || d.requiresLeave?.(url))) { requestDeparture(target); return; }
    }
    // A native hash edit added a physical entry without our ownership state.
    // Adopt it only after any live-match departure has been accepted.
    if (unowned) index++;
    applyDestination(url, source, applyLanguage);
  }
  return {
    start(): void { if (active) return; active = true; index = entry(d.history.state)?.index ?? 0; intake('initial', true); },
    intake(): void { if (active) intake('history'); },
    /** Prerequisites changed after Account/onboarding, even if its URL equals the current entry. */
    resume(): void { if (active) intake('initial'); },
    changed(replace = false): void { write(replace); },
    /** Show/tab callbacks can precede their render; publish the completed synchronous action once. */
    schedule(): void {
      if (!active || applying || pending || restoring || authorized || scheduled) return;
      scheduled = true;
      queueMicrotask(() => { scheduled = false; write(false); });
    },
    replaceLanguage(): void { write(true); },
    /** Direct-entry Back keeps the screen's own parent action and replaces its entry. */
    back(fallback: () => void, parent?: string): void {
      const target = parent === undefined ? index - 1 : Math.max(-1,
        ...Array.from(routes, ([known, route]) => known < index && route === parent ? known : -1));
      if (target >= 0) { d.traverse?.(); d.history.go(target - index); }
      else { suppressed(fallback); write(true); }
    },
    /** The route of the nearest entry before this one that `wanted` picks. A reload forgets the entries before it. */
    previous(wanted: (route: string) => boolean): string | undefined {
      const at = Math.max(-1, ...Array.from(routes, ([known, route]) => known < index && wanted(route) ? known : -1));
      return routes.get(at);
    },
    get applying() { return applying; },
  };
}
