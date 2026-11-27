import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 0;
export const caseDecls = [
  kase('settings-fullscreen', 'supported', 'active', 'unsupported', 'standalone-supported', 'standalone-unsupported'),
  kase('fullscreen-offer', 'shown', 'accepted', 'declined', 'unsupported', 'active', 'standalone-supported', 'standalone-unsupported', 'deferred-supported', 'deferred-unsupported')
];
export const decl = caseDeclaration(caseDecls);
