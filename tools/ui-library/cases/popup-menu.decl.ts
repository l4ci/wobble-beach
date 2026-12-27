import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 118;
export const caseDecls = [kase('popup-menu', 'open', 'closed', 'above', 'picked')];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}popup-menu.ts`, 'ui-module', 'small menu beside a button', ['open', 'closed', 'above'], ['popup-menu']),
  at(`${C}popup-menu.ts`, 'control:a', 'menu link', ['open'], ['popup-menu']),
  at(`${C}popup-menu.ts`, 'control:button', 'menu action', ['open', 'picked'], ['popup-menu']),
];
