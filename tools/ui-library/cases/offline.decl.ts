import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

export const order = 30;
export const caseDecls = ['home', 'match', 'result'].map(where =>
  kase(`offline-${where}`, 'offline', 'live', 'browser-offline', 'unreachable', 'local-only', 'no-profile', 'pending', 'unconfirmed', 'explanation'));
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}app-controls.ts`, 'control:button#offline-indicator', 'offline status help', ['offline', 'live', 'browser-offline', 'unreachable', 'local-only', 'no-profile', 'unconfirmed', 'explanation'], ['offline-home', 'offline-match', 'offline-result']),
];
