import { caseDeclaration, kase } from '../case-declaration.ts';

export const order = 30;
export const caseDecls = ['home', 'match', 'result'].map(where =>
  kase(`offline-${where}`, 'offline', 'live', 'browser-offline', 'unreachable', 'local-only', 'no-profile', 'pending', 'explanation'));
export const decl = caseDeclaration(caseDecls);
