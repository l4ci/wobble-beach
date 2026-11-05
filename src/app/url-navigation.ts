import { getLang } from '../i18n';
import { languageFromPath, languagePath } from './language';
import type { Lang } from '../i18n';

export type NavigationSource = 'initial' | 'history';
interface NavigationDeps {
  location: Pick<Location, 'href'>;
  history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>;
  /** The screen adapter owns guards and calls existing screen actions. */
  apply(url: URL, source: NavigationSource): void;
  route(): string;
  language(lang: Lang): void;
}
interface Entry { v: 1; index: number }
const entry = (state: unknown): Entry | null => {
  if (!state || typeof state !== 'object' || !('wbNav' in state)) return null;
  const value = state.wbNav;
  return value && typeof value === 'object' && 'v' in value && value.v === 1 && 'index' in value && Number.isSafeInteger(value.index) ? value as Entry : null;
};

/** History ownership stays here; screen rendering never writes history during intake. */
export function createUrlNavigation(d: NavigationDeps) {
  let active = false, applying = false, index = 0, last = '';
  let scheduled = false;
  const address = (u: URL) => `${u.pathname}${u.search}${u.hash}`;
  function write(replace: boolean): void {
    if (!active || applying) return;
    const u = new URL(d.location.href);
    u.pathname = languagePath(u.pathname, getLang());
    u.hash = d.route();
    const next = address(u);
    if (!replace && next === last) return;
    if (!replace) index++;
    const previous = d.history.state;
    const state = { ...(previous && typeof previous === 'object' ? previous : {}), wbNav: { v: 1, index } };
    d.history[replace ? 'replaceState' : 'pushState'](state, '', next);
    last = next;
  }
  function apply(source: NavigationSource): void {
    const u = new URL(d.location.href);
    if (source === 'history' && address(u) === last) return;
    applying = true;
    try {
      const lang = languageFromPath(u.pathname);
      if (lang) d.language(lang);
      d.apply(u, source);
    } finally { applying = false; }
    index = entry(d.history.state)?.index ?? index;
    write(true);
  }
  return {
    start(): void { if (active) return; active = true; index = entry(d.history.state)?.index ?? 0; apply('initial'); },
    intake(): void { if (active) apply('history'); },
    changed(replace = false): void { write(replace); },
    /** Show/tab callbacks can precede their render; publish the completed synchronous action once. */
    schedule(): void {
      if (!active || applying || scheduled) return;
      scheduled = true;
      queueMicrotask(() => { scheduled = false; write(false); });
    },
    replaceLanguage(): void { write(true); },
    /** Direct-entry Back keeps the screen's own parent action and replaces its entry. */
    back(fallback: () => void): void {
      if (index > 0) d.history.go(-1);
      else { applying = true; try { fallback(); } finally { applying = false; } write(true); }
    },
    get applying() { return applying; },
  };
}
