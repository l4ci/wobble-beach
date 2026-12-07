/**
 * Imprint and privacy pages (#1378). German is the binding text; English is a translation and says so; every other
 * language links to the English pages. The pages are static files (public/<path>/index.html, written by
 * `pnpm gen:legal` from `legalPageHtml`), so a crawler opens them without an account or JavaScript. The UI library
 * renders the same markup with the same stylesheet (src/styles/legal.css).
 * Imports carry the `.ts` extension: scripts/gen-legal.mjs loads this file directly in Node.
 */
import { renderLegal } from './render.ts';
import { DATENSCHUTZ_DE, IMPRESSUM_DE, PAGE_DE } from '../../i18n/legal/de.ts';
import { IMPRINT_EN, PAGE_EN, PRIVACY_EN } from '../../i18n/legal/en.ts';
import { deLegal } from '../../i18n/lang/de/legal.ts';
import { enLegal } from '../../i18n/lang/en/legal.ts';
import { LEGAL_PATHS, type LegalKind, type LegalLang } from './paths.ts';

export type { LegalKind, LegalLang };
export { legalHref } from './paths.ts';

export interface LegalPage {
  readonly lang: LegalLang;
  readonly kind: LegalKind;
  /** Site path, with the trailing slash the static directory index needs. */
  readonly path: string;
  /** Markdown subset, see render.ts. */
  readonly source: string;
}

const page = (lang: LegalLang, kind: LegalKind, path: string, source: string): LegalPage => ({ lang, kind, path, source });

export const LEGAL_PAGES: Readonly<Record<LegalLang, Readonly<Record<LegalKind, LegalPage>>>> = {
  de: { imprint: page('de', 'imprint', LEGAL_PATHS.de.imprint, IMPRESSUM_DE), privacy: page('de', 'privacy', LEGAL_PATHS.de.privacy, DATENSCHUTZ_DE) },
  en: { imprint: page('en', 'imprint', LEGAL_PATHS.en.imprint, IMPRINT_EN), privacy: page('en', 'privacy', LEGAL_PATHS.en.privacy, PRIVACY_EN) },
};

/**
 * hreflang alternates of one legal page: itself, its translation and x-default. x-default is the English page,
 * the one `legalHref` gives every language but German. The page head and the sitemap both use this list (#2129).
 */
export function legalAlternates(page: LegalPage, origin: string): { lang: string; href: string }[] {
  const other = LEGAL_PAGES[page.lang === 'de' ? 'en' : 'de'][page.kind];
  return [
    { lang: page.lang, href: `${origin}${page.path}` },
    { lang: other.lang, href: `${origin}${other.path}` },
    { lang: 'x-default', href: `${origin}${LEGAL_PAGES.en[page.kind].path}` },
  ];
}

const COPY: Record<LegalLang, typeof PAGE_DE & { labels: typeof deLegal | typeof enLegal }> = {
  de: { ...PAGE_DE, labels: deLegal },
  en: { ...PAGE_EN, labels: enLegal },
};

/** The page title: the text of the source's `# ` heading. */
export function legalTitle(page: LegalPage): string {
  return /^#\s+(.+)$/m.exec(page.source)?.[1].trim() ?? '';
}

/** Body of one legal page: header links, the translation notice (English only), the text and the legal footer. */
export function legalPageHtml(page: LegalPage): string {
  const copy = COPY[page.lang], otherLang: LegalLang = page.lang === 'de' ? 'en' : 'de';
  const link = (target: LegalPage, label: string, current = target === page): string =>
    `<a href="${target.path}"${current ? ' aria-current="page"' : ''}>${label}</a>`;
  const notice = page.lang === 'en' ? `<p class="legal-notice">${enLegal['legal.notice']}</p>` : '';
  return `<div class="legal-page" lang="${page.lang}">`
    + `<header class="legal-head"><a class="legal-home" href="/">${copy.home}</a>`
    + `<a class="legal-lang" href="${LEGAL_PAGES[otherLang][page.kind].path}" hreflang="${otherLang}" lang="${otherLang}">${copy.other}</a></header>`
    + notice
    + `<main class="legal">${renderLegal(page.source)}</main>`
    + `<footer class="legal-foot"><nav aria-label="${copy.nav}">`
    + `${link(LEGAL_PAGES[page.lang].imprint, copy.labels['legal.imprint'])} · ${link(LEGAL_PAGES[page.lang].privacy, copy.labels['legal.privacy'])}`
    + `</nav></footer></div>`;
}
