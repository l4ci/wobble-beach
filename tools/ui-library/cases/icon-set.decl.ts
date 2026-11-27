import { caseDeclaration, kase } from '../case-declaration.ts';
import { ICON_SHEET_STATES } from '../obligations.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 7;
export const caseDecls = [
  kase('icon-set', ...ICON_SHEET_STATES)
];
export const decl = caseDeclaration(caseDecls);
