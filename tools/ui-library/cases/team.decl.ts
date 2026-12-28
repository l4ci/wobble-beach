import { caseDeclaration, kase } from '../case-declaration.ts';
import { U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 121;
const STATES = ['solo', 'together', 'against', 'four', 'long-name', 'choosing'] as const;
export const caseDecls = [kase('team-setup', ...STATES)];
export const decl = caseDeclaration(caseDecls);

const S = `${U}team-setup.ts`;
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['ui-module', S], ['screen:m-team', 'src/ui/screens/defs.ts'], ['control:button#tm-go', S], ['control:button.tm-place', S], ['control:button.tm-opt', S],
    ['ui-module', `${U}team-setup-model.ts`], ['registry:ON_SCREEN.*computed', `${U}team-setup-model.ts`]] as const)
    .map(([id, file]) => at(file, id, 'set-up of a match of two against two', [...STATES], ['team-setup'])),
];
