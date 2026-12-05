import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 0;
export const caseDecls = [
  kase('settings-fullscreen', 'supported', 'active', 'unsupported', 'standalone-supported', 'standalone-unsupported'),
  kase('fullscreen-offer', 'shown', 'accepted', 'declined', 'unsupported', 'active', 'standalone-supported', 'standalone-unsupported', 'deferred-supported', 'deferred-unsupported', 'welcome-held')
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}fullscreen-offer.ts`, 'ui-module', 'component module', ['shown', 'welcome-held'], ['fullscreen-offer']),
  at(`${C}fullscreen-offer.ts`, 'control:button#fullscreen-decline', 'decline fullscreen offer', ['shown', 'declined'], ['fullscreen-offer']),
  at(`${C}fullscreen-offer.ts`, 'control:button#fullscreen-accept', 'accept fullscreen offer', ['shown', 'accepted'], ['fullscreen-offer']),
];
