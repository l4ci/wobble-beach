import { LANGUAGE_ALTERNATES, ORIGIN } from '../src/config/language-meta';
import { LEGAL_PAGES, legalAlternates } from '../src/ui/legal/pages';

interface Alternate { readonly lang: string; readonly href: string }

/** Built at build time from the lists the page heads use, so a new language or legal page needs no edit here (#2129). */
export function sitemapXml(): string {
  // Every language page and the root carry the same alternates; each one is its own canonical.
  const game = LANGUAGE_ALTERNATES.map(page => ({ loc: page.href, alternates: LANGUAGE_ALTERNATES }));
  const legal = Object.values(LEGAL_PAGES).flatMap(byKind => Object.values(byKind))
    .map(page => ({ loc: `${ORIGIN}${page.path}`, alternates: legalAlternates(page, ORIGIN) }));
  const url = ({ loc, alternates }: { loc: string; alternates: readonly Alternate[] }) => `  <url>
    <loc>${loc}</loc>
${alternates.map(alt => `    <xhtml:link rel="alternate" hreflang="${alt.lang}" href="${alt.href}"/>`).join('\n')}
  </url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${[...game, ...legal].map(url).join('\n')}
</urlset>
`;
}
