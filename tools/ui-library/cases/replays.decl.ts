import { caseDeclaration, kase } from '../case-declaration.ts';
import { U, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 15;
export const caseDecls = [
  kase('replays-empty', 'empty'),
  kase('replays-one', 'one'),
  kase('replays-long', 'long'),
  kase('replays-full', 'full-store'),
  kase('replays-rows', 'many', 'win', 'loss', 'online-own-side', 'neutral-winner', 'tournament-own-side', 'tournament', 'long-names', 'old-no-optional', 'focused'),
  kase('replays-list', 'playable', 'offline-notice', 'refused-notice', 'actions', 'delete-armed', 'delete-ready', 'delete-cancelled'),
  kase('replays-verdict', 'ok', 'checksum', 'invalid'),
  kase('replays-share-denied', 'ask', 'cancelled', 'clipboard-denied', 'copy-again'),
  kase('replays-share-too-large', 'too-large'),
  kase('replays-share-try-later', 'try-later'),
  kase('replay-viewer', 'paused', 'playing', 'loading', 'seeked', 'marks', 'controls-shown', 'controls-hidden', 'player-links')
];
export const decl = caseDeclaration(caseDecls);

const R = `${U}replays.ts`;
const V = `${U}replay-viewer.ts`;
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['replay-viewer', 'replay-viewer', 'paused'], ['replays', 'replays-empty', 'empty']] as const).map(([file, kase, state]) => at(`${U}${file}.ts`, 'ui-module', 'screen module', [state], [kase])),
  at('src/ui/screens/defs.ts', 'screen:m-replays', 'replays screen', ['empty', 'one', 'long', 'playable'], ['replays-empty', 'replays-one', 'replays-long', 'replays-list']),
  at(R, 'control:button.rp-round', 'round buttons of a replay card (play, more, close)', ['playable', 'ok', 'win', 'loss', 'focused', 'actions'], ['replays-list', 'replays-verdict', 'replays-rows']),
  at(R, 'control:button#rp-play', 'way to the Play menu from an empty list (#3253)', ['empty'], ['replays-empty']),
  at(R, 'control:button.btn', 'replay share button', ['actions', 'ask', 'cancelled', 'too-large', 'try-later'], ['replays-list', 'replays-share-denied', 'replays-share-too-large', 'replays-share-try-later']),
  at(R, 'control:button#rp-share-cancel', 'share panel: cancel before publishing', ['ask', 'cancelled'], ['replays-share-denied']),
  at(R, 'control:button#rp-share-go', 'share panel: create the link', ['ask', 'clipboard-denied', 'too-large', 'try-later'], ['replays-share-denied', 'replays-share-too-large', 'replays-share-try-later']),
  at(R, 'control:button#rp-share-copy', 'share panel: copy the link again', ['clipboard-denied', 'copy-again'], ['replays-share-denied']),
  at(R, 'control:button#rp-share-done', 'share panel: close after the link', ['clipboard-denied', 'copy-again'], ['replays-share-denied']),
  at('src/ui/components/confirm.ts', 'control:button.btn@4', 'replay delete trigger', ['actions', 'delete-armed', 'delete-cancelled', 'checksum', 'invalid'], ['replays-list', 'replays-verdict']),
  at('src/ui/screens/defs.ts', 'screen:m-replay-viewer', 'replay viewer', ['paused', 'playing'], ['replay-viewer']),
  at(V, 'control:button#replay-backward', 'transport button', ['paused', 'loading', 'seeked'], ['replay-viewer']),
  at(V, 'control:button#replay-toggle', 'transport button', ['paused', 'playing', 'loading'], ['replay-viewer']),
  at(V, 'control:button#replay-forward', 'transport button', ['paused', 'loading', 'seeked'], ['replay-viewer']),
  at(V, 'control:button#replay-hide', 'hide replay controls', ['controls-shown'], ['replay-viewer']),
  at(V, 'control:button#replay-show', 'show replay controls', ['controls-hidden'], ['replay-viewer']),
  ...same('src/storage/replay-codec.ts', 'ReplayVerdict', ['ok', 'checksum', 'invalid'], 'replay verdict', 'replays-verdict'),
];
