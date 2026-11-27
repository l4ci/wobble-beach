import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 5;
export const caseDecls = [
  kase('icon-tooltip', 'closed', 'hover', 'focus', 'locked', 'escape', 'touch-dismissed', 'beside')
];
export const decl = caseDeclaration(caseDecls);
