import { caseDeclaration, kase } from '../case-declaration.ts';

export const order = 31;
export const caseDecls = [
  kase('online-link-status', 'good', 'fair', 'poor', 'measuring', 'waiting', 'beside-offline', 'not-online'),
];
export const decl = caseDeclaration(caseDecls);
