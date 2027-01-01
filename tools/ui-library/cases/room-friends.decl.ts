import { caseDeclaration, kase } from '../case-declaration.ts';
import { C } from '../obligations.ts';
import type { Obligation } from '../types.ts';

const STATES = ['several', 'duel-room', 'none', 'guest', 'invited', 'declined', 'offline', 'old-game', 'loading', 'failed'] as const;
/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 137;
export const caseDecls = [kase('room-friends', ...STATES)];
export const decl = caseDeclaration(caseDecls);

/** The friends of a waiting room (#3248); its buttons are built from one template, so the module carries them. */
export const obligations: readonly Obligation[] = [
  ...['ui-module', 'control:button.btn', 'control:button.btn@2'].map(id => ({ key: `${C}room-friends.ts#${id}`, family: 'waiting room: friends with Invite', states: [...STATES], cases: ['room-friends'] })),
];
