import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 23;
export const caseDecls = [kase('modal-popup', 'open', 'closed', 'focus-return')];
export const decl = caseDeclaration(caseDecls);
