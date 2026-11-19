/** Browser-free language metadata. Completeness is enforced by catalogue parity tests;
 * publication follows the screen-fit check and controls every player-facing entry point. */
export interface LanguageEntry { code: string; name: string; path: string; complete: boolean; public: boolean }
export const LANGUAGES = [
  { code: 'de', name: 'Deutsch', path: '/de/', complete: true, public: true },
  { code: 'en', name: 'English', path: '/en/', complete: true, public: true },
  { code: 'es', name: 'Español', path: '/es/', complete: true, public: false },
  { code: 'it', name: 'Italiano', path: '/it/', complete: true, public: false },
  { code: 'pl', name: 'Polski', path: '/pl/', complete: false, public: false },
  { code: 'fr', name: 'Français', path: '/fr/', complete: false, public: false },
  { code: 'tr', name: 'Türkçe', path: '/tr/', complete: false, public: false },
  { code: 'da', name: 'Dansk', path: '/da/', complete: false, public: false },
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
export const langName = (code: Lang): string => LANGUAGES.find(entry => entry.code === code)!.name;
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
