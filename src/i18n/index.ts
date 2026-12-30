// Language layer: browser-free. Detection (navigator.languages) and applying to the DOM live in `app/` and `ui/`.
import type { ListKey, MsgKey, TextKey } from './keys';
import type { Msg, Params } from './types';
import { DEFAULT_LANG, FALLBACK_LANG, LANGUAGES, fallbackValue, languageLabel, type Lang, type LanguageEntry } from './registry';
export { LANGUAGES, LANGS, DEFAULT_LANG, FALLBACK_LANG, detectLang, isLang, languageFromPath, languageLabel, langPath } from './registry';
export type { Lang } from './registry';

type Table = Record<string, Msg>;

/**
 * Lazy chunks per catalogue (#2951): the start part, and the late part with the texts of the screens fetched after the
 * start. A third holds the texts of the playtest (#2982), which few players open, a fourth those of a team match (#3000),
 * a fifth those of the admin screens (#3129). The registry alone controls public availability.
 */
const LOADERS = {
  de: { start: async (): Promise<Table> => (await import('./lang/de/start')).deStart, late: async (): Promise<Table> => (await import('./lang/de/late')).deLate, playtest: async (): Promise<Table> => (await import('./lang/de/playtest')).dePlaytest, team: async (): Promise<Table> => (await import('./lang/de/team')).deTeam, admin: async (): Promise<Table> => (await import('./lang/de/admin')).deAdmin },
  en: { start: async (): Promise<Table> => (await import('./lang/en/start')).enStart, late: async (): Promise<Table> => (await import('./lang/en/late')).enLate, playtest: async (): Promise<Table> => (await import('./lang/en/playtest')).enPlaytest, team: async (): Promise<Table> => (await import('./lang/en/team')).enTeam, admin: async (): Promise<Table> => (await import('./lang/en/admin')).enAdmin },
  es: { start: async (): Promise<Table> => (await import('./lang/es/start')).esStart, late: async (): Promise<Table> => (await import('./lang/es/late')).esLate, playtest: async (): Promise<Table> => (await import('./lang/es/playtest')).esPlaytest, team: async (): Promise<Table> => (await import('./lang/es/team')).esTeam, admin: async (): Promise<Table> => (await import('./lang/es/admin')).esAdmin },
  it: { start: async (): Promise<Table> => (await import('./lang/it/start')).itStart, late: async (): Promise<Table> => (await import('./lang/it/late')).itLate, playtest: async (): Promise<Table> => (await import('./lang/it/playtest')).itPlaytest, team: async (): Promise<Table> => (await import('./lang/it/team')).itTeam, admin: async (): Promise<Table> => (await import('./lang/it/admin')).itAdmin },
  pl: { start: async (): Promise<Table> => (await import('./lang/pl/start')).plStart, late: async (): Promise<Table> => (await import('./lang/pl/late')).plLate, playtest: async (): Promise<Table> => (await import('./lang/pl/playtest')).plPlaytest, team: async (): Promise<Table> => (await import('./lang/pl/team')).plTeam, admin: async (): Promise<Table> => (await import('./lang/pl/admin')).plAdmin },
  fr: { start: async (): Promise<Table> => (await import('./lang/fr/start')).frStart, late: async (): Promise<Table> => (await import('./lang/fr/late')).frLate, playtest: async (): Promise<Table> => (await import('./lang/fr/playtest')).frPlaytest, team: async (): Promise<Table> => (await import('./lang/fr/team')).frTeam, admin: async (): Promise<Table> => (await import('./lang/fr/admin')).frAdmin },
  tr: { start: async (): Promise<Table> => (await import('./lang/tr/start')).trStart, late: async (): Promise<Table> => (await import('./lang/tr/late')).trLate, playtest: async (): Promise<Table> => (await import('./lang/tr/playtest')).trPlaytest, team: async (): Promise<Table> => (await import('./lang/tr/team')).trTeam, admin: async (): Promise<Table> => (await import('./lang/tr/admin')).trAdmin },
  da: { start: async (): Promise<Table> => (await import('./lang/da/start')).daStart, late: async (): Promise<Table> => (await import('./lang/da/late')).daLate, playtest: async (): Promise<Table> => (await import('./lang/da/playtest')).daPlaytest, team: async (): Promise<Table> => (await import('./lang/da/team')).daTeam, admin: async (): Promise<Table> => (await import('./lang/da/admin')).daAdmin },
} satisfies Record<Lang, Record<Part, () => Promise<Table>>>;
type Part = 'start' | 'late' | 'playtest' | 'team' | 'admin';

const loaded: Partial<Record<Lang, Partial<Record<Part, Table>>>> = {};
const pending = new Map<string, Promise<void>>();
const retried = new Set<string>();
/** Parts a missed text waits for: their arrival redraws, whoever fetched them. */
const missed = new Set<string>();
let arrivals = 0;
/** Counts the text files that arrived. A view that draws once compares it, so it never looks a missing text up in every frame. */
export const textArrivals = (): number => arrivals;
/** The parts asked for so far: a language counts as loaded only with all of them. */
const wanted = new Set<Part>(['start']);

const hasPart = (l: Lang, part: Part): boolean => loaded[l]?.[part] !== undefined;

/**
 * Loads one part (once). The first failed fetch of a part is retried at once (#2150: one dropped request at start shows
 * the game, not the start error); after that, a failed call makes no retry and a later call tries again.
 */
function loadPart(l: Lang, part: Part): Promise<void> {
  const id = `${l}.${part}`;
  let run = pending.get(id);
  if (!run) {
    const retryOnce = (e: unknown): Promise<Table> => {
      if (retried.has(id)) throw e;
      retried.add(id);
      return LOADERS[l][part]();
    };
    run = LOADERS[l][part]().catch(retryOnce).then(table => { (loaded[l] ??= {})[part] = table; arrivals++; }, (e: unknown) => { pending.delete(id); throw e; });
    pending.set(id, run);
  }
  return run;
}

/** Loads a language's texts: the start part, and every other part a late screen asked for, also while the start part was on its way. */
export async function loadLang(l: Lang): Promise<void> {
  let asked: number;
  do { asked = wanted.size; await Promise.all([...wanted].map(part => loadPart(l, part))); } while (asked !== wanted.size);
}
/** The start part alone, for the boot: a late text that fails must not stop the game. */
export const loadStartTexts = (l: Lang): Promise<void> => loadPart(l, 'start');
/** Loads a later part of the active language, also of one that became active meanwhile; every language chosen later brings its own along. */
async function want(part: Part): Promise<void> {
  wanted.add(part);
  while (!hasPart(current, part)) await loadPart(current, part);
}
export const loadLateTexts = (): Promise<void> => want('late');
/** Runs `show` once the late texts of the active language are there: in the same turn when they are, else after their load, and `without` when that fails. */
export function withLateTexts(show: () => void, without: () => void): void {
  if (hasPart(current, 'late')) show(); else loadLateTexts().then(show, without);
}
export const loadPlaytestTexts = (): Promise<void> => want('playtest');
export const loadTeamTexts = (): Promise<void> => want('team');
export const loadAdminTexts = (): Promise<void> => want('admin');
/** Resolves once every later part that was asked for is there or has failed: the late card then reports it. */
export const lateTextsSettled = async (): Promise<void> => { await Promise.allSettled([...wanted].filter(part => part !== 'start').map(want)); };
export const isLoaded = (l: Lang): boolean => [...wanted].every(part => hasPart(l, part));

let current: Lang = DEFAULT_LANG;
const listeners = new Set<(l: Lang) => void>();

export const getLang = (): Lang => current;

/** Sets the active language; its table must be loaded (`loadLang`), else `t()` shows keys. */
export function setLang(l: Lang): void {
  if (!hasPart(l, 'start')) throw new Error(`Language table "${l}" is not loaded`);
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
 * Startup loads only the start part of the chosen language (#2090, #2951). A miss first fetches that language's late part
 * and every other part a screen asked for in another language.
 * Complete catalogues share the German keys, so a miss after that is rare; the fallback tables then load once. The
 * listeners redraw on every arrival. A miss before the chosen language itself has arrived fetches nothing.
 */
function loadMissing(): void {
  if (!hasPart(current, 'start')) return;
  const fetchOnce = (l: Lang, parts: readonly Part[]): void => {
    const id = `${l}.${parts.join()}`;
    if (missed.has(id) || parts.every(part => hasPart(l, part))) return;
    missed.add(id);
    Promise.all(parts.map(part => loadPart(l, part))).then(() => { for (const cb of [...listeners]) cb(current); }, () => { missed.delete(id); });
  };
  const own = [...new Set<Part>(['late', ...wanted])].filter(part => !hasPart(current, part));
  if (own.length) { for (const part of own) fetchOnce(current, [part]); return; }
  for (const code of [FALLBACK_LANG, DEFAULT_LANG] as const) fetchOnce(code, ['start', 'late']);
}

function lookup(key: string): Msg | undefined {
  const own = (code: Lang): Msg | undefined => loaded[code]?.start?.[key] ?? loaded[code]?.late?.[key] ?? loaded[code]?.playtest?.[key] ?? loaded[code]?.team?.[key] ?? loaded[code]?.admin?.[key];
  if (own(current) === undefined) loadMissing();   // also when a fallback table has the text: the active language's own must still come
  return fallbackValue(current, code => own(code as Lang));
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
