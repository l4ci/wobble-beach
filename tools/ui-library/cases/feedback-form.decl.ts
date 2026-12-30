import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 122;
const STATES = ['empty', 'rated', 'as-account', 'guest', 'bug', 'bug-no-match', 'sending', 'sent', 'sent-without-replay', 'failed', 'too-many', 'signed-out', 'refused', 'closed', 'closed-with-text'];
const ASK_STATES = ['asked', 'rated', 'not-now'];
export const caseDecls = [kase('feedback-form', ...STATES), kase('home-rating-ask', ...ASK_STATES)];
export const decl = caseDeclaration(caseDecls);

const S = `${U}feedback.ts`;
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['ui-module', S], ['screen:m-feedback', 'src/ui/screens/defs.ts'], ['ui-module', `${C}rating-faces.ts`], ['control:button.fb-face', `${C}rating-faces.ts`],
    ...['textarea#fb-text', 'button#fb-send', 'button#fb-done'].map(id => [`control:${id}`, S] as const)] as const)
    .map(([id, file]) => at(file, id, 'card for ratings, feedback and bug reports', STATES, ['feedback-form'])),
  ...['ui-module', 'control:button#ra-later'].map(id => at(`${C}rating-ask.ts`, id, 'card on the home screen that asks for a rating', ASK_STATES, ['home-rating-ask'])),
  ...['sent', 'sent-without-replay', 'closed', 'too-many', 'signed-out', 'refused', 'failed'].map(outcome => at('src/ui/contracts/feedback.ts', `state:FeedbackOutcome.${outcome}`, 'what the player reads after a try', [outcome], ['feedback-form'])),
];
