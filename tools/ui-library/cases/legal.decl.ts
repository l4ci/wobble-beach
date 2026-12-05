import { caseDeclaration, kase } from '../case-declaration.ts';
import { at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 20;
export const caseDecls = [
  kase('legal-page', 'imprint-de', 'privacy-de', 'imprint-en', 'privacy-en', 'phone-320'),
  kase('legal-links', 'de', 'en', 'es')
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at('src/ui/legal/links.ts', 'control:a', 'imprint/privacy link', ['de', 'en', 'es'], ['legal-links']),
  at('src/ui/legal/render.ts', 'control:a', 'link in the legal text (mailto, tel)', ['imprint-de'], ['legal-page']),
  ...(['control:a', 'control:a.legal-home', 'control:a.legal-lang'] as const).map(id => at('src/ui/legal/pages.ts', id, 'legal page link', ['imprint-de', 'privacy-de', 'imprint-en', 'privacy-en', 'phone-320'], ['legal-page'])),
  // Kinds, languages and paths live in paths.ts, so the game links to the pages without their text (#1878).
  at('src/ui/legal/paths.ts', 'state:LegalKind.imprint', 'legal page kind', ['imprint-de', 'imprint-en'], ['legal-page']),
  at('src/ui/legal/paths.ts', 'state:LegalKind.privacy', 'legal page kind', ['privacy-de', 'privacy-en', 'phone-320'], ['legal-page']),
  ...([['src/ui/legal/paths.ts', 'state:LegalLang'], ['src/ui/legal/paths.ts', 'registry:LEGAL_PATHS'], ['src/ui/legal/pages.ts', 'registry:LEGAL_PAGES']] as const).flatMap(([file, id]) => [
    at(file, `${id}.de`, 'legal page language', ['imprint-de', 'privacy-de'], ['legal-page']),
    at(file, `${id}.en`, 'legal page language', ['imprint-en', 'privacy-en', 'phone-320'], ['legal-page']),
  ]),
];
