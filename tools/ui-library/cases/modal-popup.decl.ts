import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 23;
export const caseDecls = [kase('modal-popup', 'open', 'closed', 'focus-return')];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}modal-popup.ts`, 'ui-module', 'modal popup over a screen', ['open', 'closed', 'focus-return'], ['modal-popup']),
];
