import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 5;
export const caseDecls = [
  kase('icon-tooltip', 'closed', 'hover', 'focus', 'locked', 'escape', 'touch-dismissed', 'beside')
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}icon-tooltip.ts`, 'ui-module', 'component module', ['hover'], ['icon-tooltip']),
];
