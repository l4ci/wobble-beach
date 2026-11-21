/** Browser-free language metadata. Completeness is enforced by catalogue parity tests;
 * `public` controls every player-facing entry point (picker, detection, URL paths, hreflang). */
/** `name` is the native name, `english` the English one; pickers show both (#1233). */
export interface LanguageEntry { code: string; name: string; english: string; path: string; complete: boolean; public: boolean }
export const LANGUAGES = [
  { code: 'de', name: 'Deutsch', english: 'German', path: '/de/', complete: true, public: true },
  { code: 'en', name: 'English', english: 'English', path: '/en/', complete: true, public: true },
  { code: 'es', name: 'Español', english: 'Spanish', path: '/es/', complete: true, public: true },
  { code: 'it', name: 'Italiano', english: 'Italian', path: '/it/', complete: true, public: true },
  { code: 'pl', name: 'Polski', english: 'Polish', path: '/pl/', complete: true, public: true },
  { code: 'fr', name: 'Français', english: 'French', path: '/fr/', complete: true, public: true },
  { code: 'tr', name: 'Türkçe', english: 'Turkish', path: '/tr/', complete: true, public: true },
  { code: 'da', name: 'Dansk', english: 'Danish', path: '/da/', complete: true, public: true },
] as const satisfies readonly LanguageEntry[];

type CompleteLanguage = Extract<(typeof LANGUAGES)[number], { complete: true }>;
export type Lang = CompleteLanguage['code'];
export const COMPLETE_LANGS = LANGUAGES.filter((entry): entry is CompleteLanguage => entry.complete).map(entry => entry.code);
type PublicLanguage = Extract<(typeof LANGUAGES)[number], { public: true }>;
export type PublicLang = PublicLanguage['code'];
export const LANGS = LANGUAGES.filter((entry): entry is PublicLanguage => entry.public).map(entry => entry.code);
export const isCompleteLang = (value: unknown): value is Lang => COMPLETE_LANGS.some(code => code === value);
export const DEFAULT_LANG = 'de';
export const FALLBACK_LANG = 'en';
export const isLang = (value: unknown): value is PublicLang => LANGS.some(code => code === value);
/** Picker label: "German / Deutsch"; a language whose two names agree shows it once ("English"). */
export const languageLabel = (entry: Pick<LanguageEntry, 'name' | 'english'>): string => entry.english === entry.name ? entry.name : `${entry.english} / ${entry.name}`;
export const langLabel = (code: Lang): string => languageLabel(LANGUAGES.find(entry => entry.code === code)!);
export const langPath = (code: Lang): string => LANGUAGES.find(entry => entry.code === code)!.path;

/** First supported primary subtag in preference order; the registry argument is also useful for tooling. */
export function findBrowserLanguage(tags: readonly string[], entries: readonly LanguageEntry[] = LANGUAGES): LanguageEntry | undefined {
  for (const tag of tags) {
    const code = tag.toLowerCase().split('-')[0];
    const entry = entries.find(entry => entry.public && entry.code === code);
    if (entry) return entry;
  }
  return undefined;
}
export type BrowserLanguages = string | readonly string[] | null | undefined;
export function detectLang(tags: BrowserLanguages): PublicLang {
  const preferences = typeof tags === 'string' ? [tags] : tags ?? [];
  return (findBrowserLanguage(preferences)?.code as PublicLang | undefined) ?? FALLBACK_LANG;
}

/** Recognize only public entry directories, including subpath deployments and explicit index.html. */
export function languageFromPath(path: string): PublicLang | null {
  const directory = path.replace(/index\.html$/, '');
  return LANGS.find(code => directory.endsWith(langPath(code))) ?? null;
}

/** Shared fallback order for catalogue keys, metadata and news, including not-yet-shipped fixture languages. */
export function fallbackValue<T>(chosen: string, read: (code: string) => T | undefined): T | undefined {
  return read(chosen) ?? read(FALLBACK_LANG) ?? read(DEFAULT_LANG);
}
