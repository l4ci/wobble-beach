import type { Lang } from '../i18n';
import { deMeta } from '../i18n/lang/de/meta';
import { enMeta } from '../i18n/lang/en/meta';

const ORIGIN = 'https://wobble-beach.gg';
const copies = { de: deMeta, en: enMeta };
export const languageUrl = (lang: Lang): string => `${ORIGIN}/${lang}/`;
export const LANGUAGE_ALTERNATES = [
  { lang: 'de', href: languageUrl('de') },
  { lang: 'en', href: languageUrl('en') },
  { lang: 'x-default', href: `${ORIGIN}/` },
] as const;

/** Shared by the delivered HTML and runtime language changes, without mutable translation state. */
export function languageMetadata(lang: Lang) {
  const copy = copies[lang];
  return {
    title: copy['meta.title'],
    description: copy['meta.description'],
    shortDescription: copy['meta.shortDescription'],
    ogLocale: copy['meta.ogLocale'],
  };
}
