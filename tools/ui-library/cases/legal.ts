import { decl } from './legal.decl';
export { order } from './legal.decl';
import type { LibraryCase, StateExpectation } from '../types';
import { specimen } from '../scaffold';

/** Imprint and privacy (#1378): the static pages' markup and the link row of Settings › About and the account tab. */
const cell = (root: HTMLElement, state: string, width?: number): HTMLElement => {
  const host = document.createElement('section');
  host.dataset.state = state;
  Object.assign(host.style, { margin: '0 0 24px', background: '#f3e6c8', ...(width ? { width: `${width}px`, border: '1px dashed #1d2340' } : {}) });
  const label = document.createElement('p');
  label.textContent = width ? `${state} (${width}px)` : state;
  Object.assign(label.style, { margin: '0', padding: '4px 8px', font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340', background: '#fff' });
  root.append(host); host.append(label);
  return host;
};
const PAGES = [['imprint-de', 'de', 'imprint'], ['privacy-de', 'de', 'privacy'], ['imprint-en', 'en', 'imprint'], ['privacy-en', 'en', 'privacy']] as const;
const pageExpect = (state: string): StateExpectation[] => [
  { state, selector: `[data-state="${state}"] .legal h1` },
  { state, selector: `[data-state="${state}"] .legal h2` },
  { state, selector: `[data-state="${state}"] a.legal-home[href="/"]`, role: 'link' },
  { state, selector: `[data-state="${state}"] a.legal-lang[href]`, role: 'link' },
  { state, selector: `[data-state="${state}"] .legal-foot a[aria-current="page"]`, role: 'link' },
];

export const legal: LibraryCase[] = [
  {
    ...decl('legal-page'), group: 'Screens', presentation: 'atom', atomLayout: 'single-sheet', fitContent: true, owners: ['legal-page'],
    title: 'Legal pages · imprint / privacy · de / en / 320px',
    description: 'The production legalPageHtml() with src/styles/legal.css, the same markup scripts/gen-legal.mjs writes to public/impressum/, /datenschutz/, /imprint/ and /privacy/. German governs; the English pages carry the translation notice. Open points of the draft show as highlighted marks.',
    sources: [{ file: 'src/ui/legal/pages.ts', symbol: 'legalPageHtml', selector: '.legal-page' }, { file: 'src/ui/legal/render.ts', symbol: 'renderLegal', selector: '.legal' },
      { file: 'src/i18n/legal/de.ts', symbol: 'IMPRESSUM_DE / DATENSCHUTZ_DE' }, { file: 'src/i18n/legal/en.ts', symbol: 'IMPRINT_EN / PRIVACY_EN' }],

    capabilities: 'Static HTML with real anchors (mailto, tel, site paths); no script. The page scrolls as a normal document.',
    obligations: ['The deployed pages are covered by pnpm test:deploy (status, CSP, no JavaScript); the text itself waits for the maintainer.'],
    expectations: [
      ...PAGES.flatMap(([state]) => pageExpect(state)),
      { state: 'imprint-de', selector: '[data-state="imprint-de"] .legal a[href^="mailto:"]', role: 'link' },
      { state: 'imprint-de', selector: '[data-state="imprint-de"] .legal a[href^="tel:"]', role: 'link' },
      { state: 'privacy-en', selector: '[data-state="privacy-en"] .legal-notice' },
      ...pageExpect('phone-320'),
    ],
    async mount({ card }) {
      const { LEGAL_PAGES, legalPageHtml } = await import('../../../src/ui/legal/pages');
      const root = specimen(card, 'legalPageHtml()');
      for (const [state, lang, kind] of PAGES) cell(root, state).insertAdjacentHTML('beforeend', legalPageHtml(LEGAL_PAGES[lang][kind]));
      cell(root, 'phone-320', 320).insertAdjacentHTML('beforeend', legalPageHtml(LEGAL_PAGES.en.privacy));
    },
  },
  {
    ...decl('legal-links'), group: 'Controls', presentation: 'atom', atomLayout: 'single-sheet', owners: ['m-settings', 'm-profile'], cellHeight: 220,
    title: 'Legal links · German / English / other language',
    description: 'The production imprint/privacy link row of Settings › About and the account tab. German links to the German pages; every other language links to the English pages and shows the notice that the German text governs.',
    sources: [{ file: 'src/ui/legal/links.ts', symbol: 'renderLegalLinks', selector: '.legal-links' }],

    capabilities: 'Real anchors that open the static pages in a new tab.',
    expectations: [
      { state: 'de', selector: '[data-state="de"] a[href="/impressum/"]', role: 'link', attribute: ['target', '_blank'] },
      { state: 'de', selector: '[data-state="de"] a[href="/datenschutz/"]', role: 'link' },
      { state: 'en', selector: '[data-state="en"] a[href="/imprint/"]', role: 'link' },
      { state: 'en', selector: '[data-state="en"] .legal-links-note' },
      { state: 'es', selector: '[data-state="es"] a[href="/privacy/"][hreflang="en"]', role: 'link' },
      { state: 'es', selector: '[data-state="es"] .legal-links-note' },
    ],
    async mount({ card }) {
      const [{ legalLinksHost, renderLegalLinks }, { getLang, loadLang, setLang }] = await Promise.all([import('../../../src/ui/legal/links'), import('../../../src/i18n')]);
      const langs = ['de', 'en', 'es'] as const;
      await Promise.all(langs.map(loadLang));
      const root = specimen(card, 'renderLegalLinks()'), before = getLang();
      for (const lang of langs) {
        const host = cell(root, lang);
        host.style.background = '#fff';
        host.insertAdjacentHTML('beforeend', legalLinksHost(`legal-links-${lang}`));
        setLang(lang);
        renderLegalLinks(host.querySelector<HTMLElement>('.legal-links')!);
      }
      setLang(before);
    },
  },
];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = legal;
