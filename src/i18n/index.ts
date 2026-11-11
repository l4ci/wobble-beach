// Sprachschicht: browserfrei. Die Erkennung (navigator.language) und das Anwenden aufs DOM leben in `app/` und `ui/`.
import type { ListKey, MsgKey, TextKey } from './keys';
import type { Msg, Params } from './types';

type Table = Record<string, Msg>;

/**
 * Eine Datei je Sprache: `lang/<code>/…` anlegen, hier den Lader und den Namen eintragen. Sonst nichts.
 * Jede Tabelle ist ein eigener Chunk; `loadLang` holt sie bei Bedarf. Deutsch ist die Quellsprache: seine Schlüssel
 * definieren `MsgKey`, und `lang/en` ist dagegen typgeprüft, so dass kein Schlüssel fehlen kann.
 */
const LOADERS = {
  de: async (): Promise<Table> => (await import('./lang/de')).de,
  en: async (): Promise<Table> => (await import('./lang/en')).en,
} as const;
export type Lang = keyof typeof LOADERS;
export const LANGS = Object.keys(LOADERS) as Lang[];
export const DEFAULT_LANG: Lang = 'de';
/** Sprache, wenn die des Browsers keine Übersetzung hat. */
export const FALLBACK_LANG: Lang = 'en';
/** Eigenbezeichnung für den Umschalter (nie übersetzt: man muss die eigene Sprache wiederfinden). */
const NAMES: Record<Lang, string> = { de: 'Deutsch', en: 'English' };

const loaded: Partial<Record<Lang, Table>> = {};
const pending: Partial<Record<Lang, Promise<void>>> = {};

/** Lädt die Tabelle einer Sprache (einmal). Schlägt der Abruf fehl, kann ein späterer Aufruf es erneut versuchen. */
export function loadLang(l: Lang): Promise<void> {
  if (loaded[l]) return Promise.resolve();
  return pending[l] ??= LOADERS[l]().then(table => { loaded[l] = table; }, (e: unknown) => { delete pending[l]; throw e; });
}
export const isLoaded = (l: Lang): boolean => loaded[l] !== undefined;

export const isLang = (v: unknown): v is Lang => typeof v === 'string' && Object.prototype.hasOwnProperty.call(LOADERS, v);

/** Recognize actual language entry directories (`/de/`, `/en/`), including subpath deployments. */
export function languageFromPath(path: string): Lang | null {
  const match = /\/(de|en)\/(?:index\.html)?$/.exec(path);
  return match ? match[1] as Lang : null;
}

/** BCP-47-Tag (`navigator.language`) → unterstützte Sprache; alles andere → Englisch. */
export function detectLang(tag: string | null | undefined): Lang {
  const base = (tag ?? '').toLowerCase().split('-')[0];
  return isLang(base) ? base : FALLBACK_LANG;
}

let current: Lang = DEFAULT_LANG;
const listeners = new Set<(l: Lang) => void>();

export const getLang = (): Lang => current;
export const langName = (l: Lang): string => NAMES[l];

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

const lookup = (key: string): Msg | undefined => loaded[current]?.[key] ?? loaded[DEFAULT_LANG]?.[key];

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
