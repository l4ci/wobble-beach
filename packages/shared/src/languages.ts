/** Browser-free language metadata. A catalogue becomes public only after its complete flag is set
 * and the parity test proves that it has exactly the German key set. Incomplete entries have no public path. */
export interface LanguageEntry { code: string; name: string; path: string; complete: boolean }
export const LANGUAGES = [
  { code: 'de', name: 'Deutsch', path: '/de/', complete: true },
  { code: 'en', name: 'English', path: '/en/', complete: true },
  { code: 'es', name: 'Español', path: '/es/', complete: false },
  { code: 'it', name: 'Italiano', path: '/it/', complete: false },
  { code: 'pl', name: 'Polski', path: '/pl/', complete: false },
  { code: 'fr', name: 'Français', path: '/fr/', complete: false },
  { code: 'tr', name: 'Türkçe', path: '/tr/', complete: false },
  { code: 'da', name: 'Dansk', path: '/da/', complete: false },
] as const satisfies readonly LanguageEntry[];

type CompleteLanguage = Extract<(typeof LANGUAGES)[number], { complete: true }>;
export type Lang = CompleteLanguage['code'];
export const LANGS = LANGUAGES.filter((entry): entry is CompleteLanguage => entry.complete).map(entry => entry.code);
export const DEFAULT_LANG = 'de';
export const FALLBACK_LANG = 'en';
export const isLang = (value: unknown): value is Lang => LANGS.some(code => code === value);
export const langName = (code: Lang): string => LANGUAGES.find(entry => entry.code === code)!.name;
export const langPath = (code: Lang): string => LANGUAGES.find(entry => entry.code === code)!.path;

/** First supported primary subtag in preference order; the registry argument is also useful for tooling. */
export function findBrowserLanguage(tags: readonly string[], entries: readonly LanguageEntry[] = LANGUAGES): LanguageEntry | undefined {
  for (const tag of tags) {
    const code = tag.toLowerCase().split('-')[0];
    const entry = entries.find(entry => entry.complete && entry.code === code);
    if (entry) return entry;
  }
  return undefined;
}
export type BrowserLanguages = string | readonly string[] | null | undefined;
export function detectLang(tags: BrowserLanguages): Lang {
  const preferences = typeof tags === 'string' ? [tags] : tags ?? [];
  return (findBrowserLanguage(preferences)?.code as Lang | undefined) ?? FALLBACK_LANG;
}

/** Recognize only complete entry directories, including subpath deployments and explicit index.html. */
export function languageFromPath(path: string): Lang | null {
  const directory = path.replace(/index\.html$/, '');
  return LANGS.find(code => directory.endsWith(langPath(code))) ?? null;
}

/** Shared fallback order for catalogue keys, metadata and news, including not-yet-shipped fixture languages. */
export function fallbackValue<T>(chosen: string, read: (code: string) => T | undefined): T | undefined {
  return read(chosen) ?? read(FALLBACK_LANG) ?? read(DEFAULT_LANG);
}
