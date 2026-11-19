import { LANGS, langPath, fallbackValue, type Lang, type PublicLang } from '../i18n/registry';
import { deMeta } from '../i18n/lang/de/meta';
import { enMeta } from '../i18n/lang/en/meta';

const ORIGIN = 'https://wobble-beach.gg';
const copies = { de: deMeta, en: enMeta } satisfies Record<PublicLang, Record<keyof typeof deMeta, string>>;
export const languageUrl = (lang: Lang): string => `${ORIGIN}${langPath(lang)}`;
export const LANGUAGE_ALTERNATES = [
  ...LANGS.map(lang => ({ lang, href: languageUrl(lang) })),
  { lang: 'x-default', href: `${ORIGIN}/` },
] as const;

/** Shared by the delivered HTML and runtime language changes, without mutable translation state. */
export function languageMetadata(lang: Lang) {
  const copy = fallbackValue(lang, code => copies[code as keyof typeof copies])!;
  return {
    title: copy['meta.title'],
    description: copy['meta.description'],
    shortDescription: copy['meta.shortDescription'],
    ogLocale: copy['meta.ogLocale'],
  };
}
