import type { Lang } from '../src/i18n';
import { LANGUAGE_ALTERNATES, languageMetadata, languageUrl } from '../src/config/language-meta';

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Localize one built document; the root remains usable under arbitrary hosting subpaths. */
export function languageEntry(html: string, lang: Lang, nested: boolean): string {
  const copy = languageMetadata(lang);
  const url = nested ? languageUrl(lang) : LANGUAGE_ALTERNATES[2].href;
  let result = html.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(copy.title)}</title>`);
  const metadata: Record<string, string> = {
    description: copy.description, 'og:title': copy.title, 'twitter:title': copy.title,
    'og:description': copy.shortDescription, 'twitter:description': copy.shortDescription,
    'og:locale': copy.ogLocale, 'og:url': url,
  };
  result = result.replace(/<meta (name|property)="([^"]+)" content="[^"]*">/g,
    (tag, attr: string, key: string) => key in metadata ? `<meta ${attr}="${key}" content="${escapeHtml(metadata[key])}">` : tag);
  result = result.replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">`);
  if (nested) result = result.replace(/((?:src|href)=")\.\//g, '$1../');
  return result;
}
