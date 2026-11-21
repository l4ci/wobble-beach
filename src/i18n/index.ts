// Sprachschicht: browserfrei. Die Erkennung (navigator.languages) und das Anwenden aufs DOM leben in `app/` und `ui/`.
import type { ListKey, MsgKey, TextKey } from './keys';
import type { Msg, Params } from './types';
import { DEFAULT_LANG, FALLBACK_LANG, fallbackValue, type Lang } from './registry';
export { LANGUAGES, LANGS, DEFAULT_LANG, FALLBACK_LANG, detectLang, isLang, languageFromPath, langLabel, languageLabel, langPath } from './registry';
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

/** Lädt die Tabelle einer Sprache (einmal). Schlägt der Abruf fehl, kann ein späterer Aufruf es erneut versuchen. */
export function loadLang(l: Lang): Promise<void> {
  if (loaded[l]) return Promise.resolve();
  return pending[l] ??= LOADERS[l]().then(table => { loaded[l] = table; }, (e: unknown) => { delete pending[l]; throw e; });
}
export const isLoaded = (l: Lang): boolean => loaded[l] !== undefined;

/** Preserve the established one-table de/en startup; later languages also load shared fallbacks. */
export async function loadLangWithFallback(lang: Lang): Promise<void> {
  await loadLang(lang);
  if (lang === DEFAULT_LANG || lang === FALLBACK_LANG) return;
  const fallbacks: readonly Lang[] = [FALLBACK_LANG, DEFAULT_LANG];
  await Promise.all(fallbacks.filter(code => code !== lang).map(code => loadLang(code).catch(() => undefined)));
}

let current: Lang = DEFAULT_LANG;
const listeners = new Set<(l: Lang) => void>();

export const getLang = (): Lang => current;

/** Setzt die aktive Sprache; ihre Tabelle muss geladen sein (`loadLang`), sonst zeigt `t()` Schlüssel. */
export function setLang(l: Lang): void {
  if (!loaded[l]) throw new Error(`Language table "${l}" is not loaded`);
  if (l === current) return;
  current = l;
  for (const cb of [...listeners]) cb(l);
}

/** Meldet jeden Sprachwechsel; gibt die Abmeldung zurück. */
export function onLangChange(cb: (l: Lang) => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

const lookup = (key: string): Msg | undefined => fallbackValue(current, code => loaded[code as Lang]?.[key]);

/** `{name}` → Wert; `{name|eins|mehr}` → Wortform nach der Zahl `name` (Plural-Kategorie `one` der aktiven Sprache, sonst die zweite). */
function fill(text: string, p?: Params): string {
  if (!p) return text;
  return text.replace(/\{(\w+)(?:\|([^|{}]*)\|([^|{}]*))?\}/g, (m, k: string, one?: string, other?: string) => {
    if (!(k in p)) return m;
    if (one === undefined) return String(p[k]);
    return new Intl.PluralRules(current).select(Number(p[k])) === 'one' ? one : other!;
  });
}

/** Text zum Schlüssel in der aktiven Sprache; `{name}` wird aus `params` gefüllt, `{name|eins|mehr}` wählt die Wortform zur Zahl. Unbekannter Schlüssel → der Schlüssel selbst (sichtbar statt Absturz). */
export function t(key: TextKey, params?: Params): string {
  const m = lookup(key);
  return typeof m === 'string' ? fill(m, params) : key;
}

/** Für zur Laufzeit gebaute Schlüssel (`menu.diff.${i}`): die eine Stelle, die behauptet, der String sei ein Textschlüssel. Ein unbekannter Schlüssel erscheint in `t` als er selbst. */
export const textKey = (key: string): TextKey => key as TextKey;

/** Liste zum Schlüssel (Quips, Namenslisten) in der aktiven Sprache. */
export function tList(key: ListKey): readonly string[] {
  const m = lookup(key);
  return typeof m === 'string' || m === undefined ? [] : m;
}

export type { MsgKey, TextKey, ListKey, Msg, Params };
