// Language layer: browser-free. Detection (navigator.languages) and applying to the DOM live in `app/` and `ui/`.
import type { ListKey, MsgKey, TextKey } from './keys';
import type { Msg, Params } from './types';
import { DEFAULT_LANG, FALLBACK_LANG, LANGUAGES, fallbackValue, languageLabel, type Lang, type LanguageEntry } from './registry';
export { LANGUAGES, LANGS, DEFAULT_LANG, FALLBACK_LANG, detectLang, isLang, languageFromPath, languageLabel, langPath } from './registry';
export type { Lang } from './registry';

type Table = Record<string, Msg>;

/** One lazy chunk per complete catalogue; the registry alone controls public availability. */
const LOADERS = {
  de: async (): Promise<Table> => (await import('./lang/de')).de,
  en: async (): Promise<Table> => (await import('./lang/en')).en,
  es: async (): Promise<Table> => (await import('./lang/es')).es,
  it: async (): Promise<Table> => (await import('./lang/it')).it,
  pl: async (): Promise<Table> => (await import('./lang/pl')).pl,
  fr: async (): Promise<Table> => (await import('./lang/fr')).fr,
  tr: async (): Promise<Table> => (await import('./lang/tr')).tr,
  da: async (): Promise<Table> => (await import('./lang/da')).da,
} satisfies Record<Lang, () => Promise<Table>>;

const loaded: Partial<Record<Lang, Table>> = {};
const pending: Partial<Record<Lang, Promise<void>>> = {};

/** Texts of a screen that loads later, in every language: a language change on that screen needs no second request. */
const late: Partial<Record<Lang, Table>> = {};
/** Called by a lazy screen's module with the texts only it shows. Before that, `t()` does not know them. */
export function addTexts(tables: Record<Lang, Table>): void {
  for (const code in tables) late[code as Lang] = { ...late[code as Lang], ...tables[code as Lang] };
}

const retried = new Set<Lang>();

/**
 * Loads a language's table (once). The first failed fetch of a language is retried at once (#2150: one dropped request
 * at start shows the game, not the start error); after that, a failed call makes no retry and a later call tries again.
 */
export function loadLang(l: Lang): Promise<void> {
  if (loaded[l]) return Promise.resolve();
  const retryOnce = (e: unknown): Promise<Table> => {
    if (retried.has(l)) throw e;
    retried.add(l);
    return LOADERS[l]();
  };
  return pending[l] ??= LOADERS[l]().catch(retryOnce).then(table => { loaded[l] = table; }, (e: unknown) => { delete pending[l]; throw e; });
}
export const isLoaded = (l: Lang): boolean => loaded[l] !== undefined;

let current: Lang = DEFAULT_LANG;
const listeners = new Set<(l: Lang) => void>();

export const getLang = (): Lang => current;

/** Sets the active language; its table must be loaded (`loadLang`), else `t()` shows keys. */
export function setLang(l: Lang): void {
  if (!loaded[l]) throw new Error(`Language table "${l}" is not loaded`);
  if (l === current) return;
  current = l;
  for (const cb of [...listeners]) cb(l);
}

/**
 * Picker label (#1233, #2163): English and native name ("German / Deutsch"), so a player who cannot read the active language
 * still finds their own; the active language itself shows its native name only ("Deutsch" in the German list).
 */
export const languageChoiceLabel = (entry: Pick<LanguageEntry, 'code' | 'name' | 'english'>): string => entry.code === current ? entry.name : languageLabel(entry);
export const langLabel = (code: Lang): string => languageChoiceLabel(LANGUAGES.find(entry => entry.code === code)!);

/** Reports every language change and every fallback table that arrives after a miss; returns the unsubscribe. */
export function onLangChange(cb: (l: Lang) => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/**
 * Startup loads only the chosen table (#2090). Complete catalogues share the German keys, so a miss is rare; on one, the
 * fallback tables load once and the listeners redraw. A miss before the chosen table itself has arrived fetches nothing.
 */
function loadFallbacks(): void {
  if (!loaded[current]) return;
  for (const code of [FALLBACK_LANG, DEFAULT_LANG] as const) {
    if (loaded[code] || pending[code]) continue;
    loadLang(code).then(() => { for (const cb of [...listeners]) cb(current); }, () => undefined);
  }
}

function lookup(key: string): Msg | undefined {
  const m = fallbackValue(current, code => loaded[code as Lang]?.[key] ?? late[code as Lang]?.[key]);
  if (m === undefined) loadFallbacks();
  return m;
}

/** `{name}` → value; two forms select `one`/other; three forms select `one`/`few`/remaining categories (Polish integer `many`). */
function fill(text: string, p?: Params): string {
  if (!p) return text;
  return text.replace(/\{(\w+)(?:\|([^|{}]*)\|([^|{}]*)(?:\|([^|{}]*))?)?\}/g, (m, k: string, one?: string, other?: string, many?: string) => {
    if (!(k in p)) return m;
    if (one === undefined) return String(p[k]);
    const category = new Intl.PluralRules(current).select(Number(p[k]));
    if (category === 'one') return one;
    return many === undefined || category === 'few' ? other! : many;
  });
}

/** Text for the key in the active language; `{name}` is filled from `params`, `{name|one|other}` or `{name|one|few|many}` picks the word form for the number. Unknown key → the key itself (visible instead of a crash). */
export function t(key: TextKey, params?: Params): string {
  const m = lookup(key);
  return typeof m === 'string' ? fill(m, params) : key;
}

/** For keys built at runtime (`menu.diff.${i}`): the one place that claims the string is a text key. An unknown key shows in `t` as itself. */
export const textKey = (key: string): TextKey => key as TextKey;

/** List for the key (quips, name lists) in the active language. */
export function tList(key: ListKey): readonly string[] {
  const m = lookup(key);
  return typeof m === 'string' || m === undefined ? [] : m;
}

export type { MsgKey, TextKey, ListKey, Msg, Params };
