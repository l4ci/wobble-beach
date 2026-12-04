/**
 * Site paths of the static imprint and privacy pages (#1378). The game links to them and needs nothing else of the
 * pages: their text stays out of the game's code (#1878). Imports carry the `.ts` extension: scripts/gen-legal.mjs
 * loads `pages.ts`, and with it this file, directly in Node.
 */
export type LegalKind = 'imprint' | 'privacy';
export type LegalLang = 'de' | 'en';

export const LEGAL_PATHS: Readonly<Record<LegalLang, Readonly<Record<LegalKind, string>>>> = {
  de: { imprint: '/impressum/', privacy: '/datenschutz/' },
  en: { imprint: '/imprint/', privacy: '/privacy/' },
};

/** German players get the binding German page; every other language gets the English translation. */
export function legalHref(lang: string, kind: LegalKind): string {
  return LEGAL_PATHS[lang === 'de' ? 'de' : 'en'][kind];
}
