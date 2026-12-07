import { LANGS, langPath, fallbackValue, type Lang, type PublicLang } from '../i18n/registry';
import { deMeta } from '../i18n/lang/de/meta';
import { enMeta } from '../i18n/lang/en/meta';
import { esMeta } from '../i18n/lang/es/meta';
import { itMeta } from '../i18n/lang/it/meta';
import { plMeta } from '../i18n/lang/pl/meta';
import { frMeta } from '../i18n/lang/fr/meta';
import { trMeta } from '../i18n/lang/tr/meta';
import { daMeta } from '../i18n/lang/da/meta';

const ORIGIN = 'https://wobble-beach.gg';
const copies = { de: deMeta, en: enMeta, es: esMeta, it: itMeta, pl: plMeta, fr: frMeta, tr: trMeta, da: daMeta } satisfies Record<PublicLang, Record<keyof typeof deMeta, string>>;
export const languageUrl = (lang: Lang): string => `${ORIGIN}${langPath(lang)}`;
/** The root document's own URL: the x-default. */
export const ROOT_URL = `${ORIGIN}/`;
/** Delivered language of the root `/`, the x-default (maintainer decision 2026-12-07). The runtime still picks URL, stored, browser language. */
export const ROOT_LANG: Lang = 'en';
export const LANGUAGE_ALTERNATES = [
  ...LANGS.map(lang => ({ lang, href: languageUrl(lang) })),
  { lang: 'x-default', href: ROOT_URL },
] as const;

/** Shared by the delivered HTML and runtime language changes, without mutable translation state. */
export function languageMetadata(lang: Lang) {
  const copy = fallbackValue(lang, code => copies[code as keyof typeof copies])!;
  return {
    title: copy['meta.title'],
    description: copy['meta.description'],
    shortDescription: copy['meta.shortDescription'],
    ogLocale: copy['meta.ogLocale'],
    imageAlt: copy['meta.imageAlt'],
  };
}

export const SITE_NAME = 'Wobble Beach';
export const OG_IMAGE_URL = `${ORIGIN}/og-image.png`;

/** `og:locale:alternate` values: the Open Graph locales of every other public language. */
export const ogLocaleAlternates = (lang: Lang): string[] => {
  const own = languageMetadata(lang).ogLocale;
  return Object.values(copies).map(copy => copy['meta.ogLocale']).filter(locale => locale !== own);
};

/** schema.org `WebApplication` (JSON-LD) for the entry document at `url`. A free game: price 0, no rating. */
export function structuredData(lang: Lang, url: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: SITE_NAME,
    description: languageMetadata(lang).description,
    inLanguage: lang,
    url,
    image: OG_IMAGE_URL,
    applicationCategory: 'GameApplication',
    operatingSystem: 'Any',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
  };
}
