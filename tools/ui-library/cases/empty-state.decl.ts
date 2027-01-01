import { caseDeclaration, kase } from '../case-declaration.ts';
import type { Obligation } from '../types.ts';

const SCENES = ['chest', 'mailbox', 'bottle', 'podium', 'search', 'camera', 'cup', 'castle'] as const;
const STATES = [...SCENES, 'no-action'] as const;
/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 136;
export const caseDecls = [kase('empty-state', ...STATES)];
export const decl = caseDeclaration(caseDecls);

const E = 'src/ui/components/empty-state.ts';
/** The shared empty state (#3253): one state per prop, and one without a next step. Its screens check it in their own cases. */
export const obligations: readonly Obligation[] = [
  { key: `${E}#ui-module`, family: 'empty state: scene, title, sentence, next step', states: [...STATES], cases: ['empty-state'] },
];
