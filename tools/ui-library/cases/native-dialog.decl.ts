import { caseDeclaration, kase } from '../case-declaration.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 27;
export const caseDecls = [kase('native-dialog', 'open', 'dismissed', 'focus-return')];
export const decl = caseDeclaration(caseDecls);

/** The native modal question mechanics behind the fullscreen offer, the referral offer and navigation-leave (#1825). */
export const obligations: readonly Obligation[] = [
  { key: 'src/ui/components/native-dialog.ts#ui-module', family: 'native modal question', states: ['open', 'dismissed', 'focus-return'], cases: ['native-dialog'] },
];
