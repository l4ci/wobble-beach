import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 118;
export const caseDecls = [
  kase('mode-select-playtest', 'running', 'off'),
  kase('playtest-card', 'bot-only', 'all-ways'),
  kase('playtest-question', 'empty', 'answered', 'sent', 'failed'),
];
export const decl = caseDeclaration(caseDecls);

const S = `${U}playtest.ts`, Q = `${C}playtest-question.ts`, P = 'src/ui/contracts/playtest.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${U}mode-select.ts`, 'control:button#playtest-strip', 'entry to the playtest', ['running', 'off'], ['mode-select-playtest']),
  ...([['ui-module', S], ['screen:m-playtest', 'src/ui/screens/defs.ts'], ...['rate', 'bot', 'quick', 'friend'].map(id => [`control:button#pt-${id}`, S] as const),
    ...['wasd', 'touch', 'gamepad'].map(id => [`registry:DEVICES.${id}`, 'src/ui/playtest-controls.ts'] as const),
    ...['crouch', 'spike', 'dive'].map(id => [`registry:PLAYTEST_MOVES.${id}`, P] as const)] as const)
    .map(([id, file]) => at(file, id, 'playtest card with the moves and their controls', ['bot-only', 'all-ways'], ['playtest-card'])),
  ...['ui-module', 'control:button[data-vote=up]', 'control:button[data-vote=down]', 'control:textarea#pq-text', ...['later', 'send', 'ok'].map(id => `control:button#pq-${id}`)].map(id => at(Q, id, 'question about the moves', ['empty', 'answered', 'sent', 'failed'], ['playtest-question'])),
];
