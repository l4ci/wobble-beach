import { caseDeclaration, kase } from '../case-declaration.ts';
import { U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 39;
export const caseDecls = [
  kase('mode-select-ranked', 'switch-off', 'two-modes'),
  kase('ranked-choice', 'no-last', 'last-classic', 'last-turbo', 'no-place'),
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['ui-module', `${U}ranked-choice.ts`], ['screen:m-ranked', 'src/ui/screens/defs.ts'], ['control:button#rk-', `${U}ranked-choice.ts`]] as const)
    .map(([id, file]) => at(file, id, 'choice of the ranked mode', ['no-last', 'last-classic', 'last-turbo', 'no-place'], ['ranked-choice'])),
];
