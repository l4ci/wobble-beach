import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 14;
export const caseDecls = [
  kase('leaderboard', 'off', 'signin', 'loading', 'error', 'empty', 'ready', 'outside', 'no-entry', 'unrated', 'inactive', 'tie', 'long-name', 'scopes', 'scope-country', 'scope-fallback', 'rules-help'),
  kase('leaderboard-hidden', 'hidden', 'hide-help')
];
export const decl = caseDeclaration(caseDecls);
