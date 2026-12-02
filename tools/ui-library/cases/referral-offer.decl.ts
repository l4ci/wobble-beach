import { caseDeclaration, kase } from '../case-declaration.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 25;
export const caseDecls = [
  kase('referral-offer', 'named', 'nameless', 'accepted', 'declined'),
];
export const decl = caseDeclaration(caseDecls);

const FILE = 'src/ui/components/referral-offer.ts';
const at = (id: string, family: string, states: readonly string[]): Obligation =>
  ({ key: `${FILE}#${id}`, family, states, cases: ['referral-offer'] });
/** The invitation question before an invite link's code is stored (#1806). */
export const obligations: readonly Obligation[] = [
  at('ui-module', 'component module', ['named', 'nameless']),
  at('control:button#referral-decline', 'decline invitation', ['named', 'declined']),
  at('control:button#referral-accept', 'accept invitation', ['named', 'accepted']),
];
