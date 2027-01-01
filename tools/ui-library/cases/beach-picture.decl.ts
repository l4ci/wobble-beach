import { caseDeclaration, kase } from '../case-declaration.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 36;
const STATES = ['figure', 'two-figures', 'text', 'band', 'stage', 'sky-online', 'sky-solo', 'sky-local', 'botEasy', 'botMedium', 'botHard', 'globe', 'trophy', 'card'] as const;
export const caseDecls = [
  kase('beach-picture', ...STATES),
];
export const decl = caseDeclaration(caseDecls);

export const obligations: readonly Obligation[] = [
  { key: 'src/ui/components/beach-picture.ts#ui-module', family: 'beach picture', states: STATES, cases: ['beach-picture'] },
];
