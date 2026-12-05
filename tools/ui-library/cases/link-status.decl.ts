import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

export const order = 31;
export const caseDecls = [
  kase('online-link-status', 'good', 'fair', 'poor', 'measuring', 'waiting', 'beside-offline', 'not-online'),
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}link-status.ts`, 'ui-module', 'online link mark and waiting notice', ['good', 'fair', 'poor', 'measuring', 'waiting', 'beside-offline', 'not-online'], ['online-link-status']),
  ...same(`${C}link-status.ts`, 'LinkQuality', ['good', 'fair', 'poor'], 'online link step', 'online-link-status'),
];
