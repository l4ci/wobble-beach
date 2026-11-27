import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 20;
export const caseDecls = [
  kase('legal-page', 'imprint-de', 'privacy-de', 'imprint-en', 'privacy-en', 'phone-320'),
  kase('legal-links', 'de', 'en', 'es')
];
export const decl = caseDeclaration(caseDecls);
