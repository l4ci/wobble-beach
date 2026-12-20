import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 9;
export const caseDecls = [
  kase('feedback-toast', 'text-toast', 'ticket-version-toast', 'ticket-refused-toast', 'ticket-offline-toast', 'ticket-busy-toast', 'ticket-blocked-refused-toast', 'ticket-server-error-toast', 'ticket-wait-toast', 'ticket-career-wait-toast', 'pad-fallback-keyboard-toast', 'pad-fallback-pad-toast', 'achievement-toast', 'reward-toast', 'claimed-toast', 'rarity-toast', 'level-required-toast', 'warning-toast', 'purchase-toast', 'purchase-set-toast', 'quest-toast', 'needs-connection-toast', 'stale-quote-toast', 'out-of-season-toast', 'not-booked-toast', 'result-not-saved-toast', 'match-not-stored-toast', 'merged-toast', 'three-stacked', 'queue-draining', 'dismissed', 'action-toast', 'action-closed', 'action-run', 'action-merged-toast', 'action-merged-closed'),
  kase('feedback-spinner', 'boot-screen', 'in-game-overlay', 'announced-line', 'ball-hidden'),
  kase('feedback-start-wait', 'waiting', 'input-blocked', 'cancel-ready', 'cancelled'),
  kase('feedback-confirm', 'idle', 'armed-countdown', 'confirm-ready'),
  kase('feedback-danger-link', 'link', 'box-open', 'final-ready', 'cancelled')
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}match-start-notice.ts`, 'ui-module', 'unverified or blocked match start notice', ['ticket-version-toast', 'ticket-refused-toast', 'ticket-offline-toast', 'ticket-busy-toast', 'ticket-blocked-refused-toast', 'ticket-server-error-toast', 'ticket-wait-toast', 'ticket-career-wait-toast'], ['feedback-toast']),
  // #2572: a side whose saved gamepad is absent at match start; game/session.ts fires it through the match wiring.
  at(`${C}pad-fallback-notice.ts`, 'ui-module', 'absent gamepad fallback notice', ['pad-fallback-keyboard-toast', 'pad-fallback-pad-toast'], ['feedback-toast']),
  // #2511: a result whose save kept failing for about 10 minutes; app/match-settlement.ts decides when it shows.
  at(`${C}result-notice.ts`, 'ui-module', 'result not saved notice', ['result-not-saved-toast'], ['feedback-toast']),
  at(`${C}start-wait.ts`, 'control:create:button@mountStartWait', 'cancel a waiting match start', ['cancel-ready', 'cancelled'], ['feedback-start-wait']),
  at(`${C}toast.ts`, 'control:create:button@build', 'dismiss a notification; run its action on a separate button (#2646)', ['text-toast', 'achievement-toast', 'reward-toast', 'claimed-toast', 'rarity-toast', 'level-required-toast', 'needs-connection-toast', 'stale-quote-toast', 'out-of-season-toast', 'not-booked-toast', 'merged-toast', 'three-stacked', 'queue-draining', 'dismissed', 'action-toast', 'action-closed', 'action-run', 'action-merged-toast', 'action-merged-closed'], ['feedback-toast']),
  // #1715: a toast that reports no gain shows a notice mark; gain toasts show the icon of the thing (one state each in feedback-toast).
  at(`${C}toast.ts`, 'state:NoticeIconId.mark:info', 'plain notice mark', ['text-toast'], ['feedback-toast']),
  at(`${C}toast.ts`, 'state:NoticeIconId.mark:warning', 'warning notice mark', ['warning-toast', 'needs-connection-toast'], ['feedback-toast']),
  ...([['confirm', 'feedback-confirm', 'idle'], ['spinner', 'feedback-spinner', 'boot-screen'], ['start-wait', 'feedback-start-wait', 'waiting'], ['toast', 'feedback-toast', 'text-toast']] as const).map(([file, kase, state]) => at(`${C}${file}.ts`, 'ui-module', 'component module', [state], [kase])),
  at(`${C}confirm.ts`, 'control:button~ ', 'danger link', ['link', 'cancelled'], ['feedback-danger-link']),
  at(`${C}confirm.ts`, 'control:button~screens.common.cancel', 'danger cancel button', ['box-open', 'cancelled'], ['feedback-danger-link']),
  at(`${C}confirm.ts`, 'control:button~ @2', 'danger final button', ['box-open', 'final-ready'], ['feedback-danger-link']),
  // #2267: the inline confirm row of each replay (confirmButtons()); the replay screen shows it as replays-list.
  at(`${C}confirm.ts`, 'control:button.btn', 'inline confirm trigger', ['idle', 'armed-countdown'], ['feedback-confirm']),
  at(`${C}confirm.ts`, 'control:button.btn@2', 'inline confirm cancel button', ['armed-countdown', 'confirm-ready'], ['feedback-confirm']),
  at(`${C}confirm.ts`, 'control:button.btn@3', 'inline confirm final button', ['armed-countdown', 'confirm-ready'], ['feedback-confirm']),
];
