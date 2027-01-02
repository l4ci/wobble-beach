import { caseDeclaration, kase } from '../case-declaration.ts';
import { U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 121;
const STATES = ['solo', 'together', 'against', 'four', 'longer-name', 'long-name', 'choosing', 'rules', 'custom', 'custom-special'] as const;
const ROOM = ['waiting', 'joined', 'full-side', 'guest', 'left', 'left-guest', 'version', 'qr-code', 'longer-names', 'longest-names'] as const;
export const caseDecls = [kase('team-setup', ...STATES), kase('team-room', ...ROOM)];
export const decl = caseDeclaration(caseDecls);

const S = `${U}team-setup.ts`, R = `${U}team-room.ts`, C = 'src/ui/components/team-court.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['ui-module', S], ['screen:m-team', 'src/ui/screens/defs.ts'], ['control:button#tm-go', S], ['control:button#tm-remove', S],
    ['ui-module', `${U}team-setup-model.ts`], ['ui-module', C], ['control:button.tm-place', C]] as const)
    .map(([id, file]) => at(file, id, 'set-up of a match of two against two', [...STATES], ['team-setup'])),
  at('src/ui/components/match-rules.ts', 'ui-module', 'options of a local match', ['rules', 'custom', 'custom-special'], ['team-setup']),
  at(R, 'ui-module', 'room of two against two between two devices', [...ROOM], ['team-room']),
  ...([['me', 'waiting'], ['free', 'waiting'], ['bot', 'waiting'], ['person', 'joined']] as const).map(([kind, state]) => at(C, `state:CourtSpot.kind.${kind}`, 'who has a place on the court', [state], ['team-room'])),
];
