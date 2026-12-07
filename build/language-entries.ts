import type { Lang } from '../src/i18n';
import { fallbackValue, type PublicLang } from '../src/i18n/registry';
import { ABOUT } from '../src/i18n/lang/about';
import { IMAGE_ALT } from '../src/i18n/lang/image-alt';
import { LANGUAGE_ALTERNATES, ROOT_LANG, languageMetadata, languageUrl, ogLocaleAlternates, structuredData } from '../src/config/language-meta';

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** JSON for a `<script type="application/ld+json">` data block: no `<` can end the element early. */
const jsonLd = (data: unknown): string => JSON.stringify(data).replace(/</g, '\\u003c');

/** Localize one built document; the root remains usable under arbitrary hosting subpaths. */
export function languageEntry(html: string, lang: Lang, nested: boolean): string {
  const copy = languageMetadata(lang);
  const url = nested ? languageUrl(lang) : LANGUAGE_ALTERNATES.find(entry => entry.lang === 'x-default')!.href;
  let result = html.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(copy.title)}</title>`);
  const metadata: Record<string, string> = {
    description: copy.description, 'og:title': copy.title, 'twitter:title': copy.title,
    'og:description': copy.shortDescription, 'twitter:description': copy.shortDescription,
    'og:locale': copy.ogLocale, 'og:url': url, 'og:image:alt': fallbackValue(lang, code => IMAGE_ALT[code as PublicLang])!,
  };
  result = result.replace(/<meta (name|property)="([^"]+)" content="[^"]*">/g,
    (tag, attr: string, key: string) => key in metadata ? `<meta ${attr}="${key}" content="${escapeHtml(metadata[key])}">` : tag);
  result = result.replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">`);
  let wroteAlternates = false;
  result = result.replace(/<link rel="alternate" hreflang="[^"]+" href="[^"]*">/g, () => {
    if (wroteAlternates) return '';
    wroteAlternates = true;
    return LANGUAGE_ALTERNATES.map(entry => `<link rel="alternate" hreflang="${entry.lang}" href="${entry.href}">`).join('\n');
  });
  let wroteLocales = false;
  result = result.replace(/<meta property="og:locale:alternate" content="[^"]*">\n?/g, () => {
    if (wroteLocales) return '';
    wroteLocales = true;
    return ogLocaleAlternates(lang).map(locale => `<meta property="og:locale:alternate" content="${locale}">\n`).join('');
  });
  // A data block, not a script: the CSP's script-src does not apply to it, so it needs no hash.
  result = result.replace(/<script type="application\/ld\+json">.*?<\/script>/s,
    () => `<script type="application/ld+json">${jsonLd(structuredData(lang, url))}</script>`);
  // Without script every noscript text shows: the entry's own language comes first.
  result = result.replace(/(<noscript>.*?)((?:<p lang="[a-z]+"[^>]*>.*?<\/p>)+)/s, (_, start: string, texts: string) => {
    const own = (p: string) => p.startsWith(`<p lang="${lang}"`);
    const paragraphs = texts.match(/<p lang="[a-z]+"[^>]*>.*?<\/p>/gs)!;
    return start + [...paragraphs.filter(own), ...paragraphs.filter(p => !own(p))].join('');
  });
  // One game description per page, in the page's own language, for script-less visitors and crawlers.
  const about = escapeHtml(fallbackValue(lang, code => ABOUT[code as PublicLang])!);
  result = result.replace(/<p class="about" lang="[a-z]+"([^>]*)>[^<]*<\/p>/, (_, attrs: string) => `<p class="about" lang="${lang}"${attrs}>${about}</p>`);
  if (nested) result = result.replace(/((?:src|href)=")\.\//g, '$1../');
  return result;
}

/** The root `/` document: the x-default, delivered in `ROOT_LANG`. */
export const rootEntry = (html: string): string => languageEntry(html, ROOT_LANG, false);
