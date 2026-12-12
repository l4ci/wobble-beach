import { caseDeclaration, kase } from '../case-declaration.ts';
import { U, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 15;
export const caseDecls = [
  kase('replays-empty', 'empty'),
  kase('replays-one', 'one'),
  kase('replays-long', 'long'),
  kase('replays-list', 'playable', 'offline-notice', 'refused-notice', 'delete-armed', 'delete-ready', 'delete-cancelled'),
  kase('replays-verdict', 'ok', 'checksum', 'invalid'),
  kase('replays-share-denied', 'clipboard-denied'),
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
  at(R, 'control:button.btn', 'replay open button', ['playable', 'ok', 'checksum', 'invalid'], ['replays-list', 'replays-verdict']),
  at(R, 'control:button.btn@2', 'replay share button', ['ok', 'checksum', 'invalid', 'clipboard-denied', 'too-large', 'try-later'], ['replays-verdict', 'replays-share-denied', 'replays-share-too-large', 'replays-share-try-later']),
  at(R, 'control:button.btn@3', 'replay delete button', ['delete-armed', 'delete-cancelled'], ['replays-list']),
  at(R, 'control:button.btn@4', 'replay delete cancel button', ['delete-armed', 'delete-cancelled'], ['replays-list']),
  at(R, 'control:button.btn@5', 'replay delete confirm button', ['delete-armed', 'delete-ready'], ['replays-list']),
  at('src/ui/screens/defs.ts', 'screen:m-replay-viewer', 'replay viewer', ['paused', 'playing'], ['replay-viewer']),
  at(V, 'control:button#replay-backward', 'transport button', ['paused', 'loading', 'seeked'], ['replay-viewer']),
  at(V, 'control:button#replay-toggle', 'transport button', ['paused', 'playing', 'loading'], ['replay-viewer']),
  at(V, 'control:button#replay-forward', 'transport button', ['paused', 'loading', 'seeked'], ['replay-viewer']),
  at(V, 'control:button#replay-close', 'back button', ['paused'], ['replay-viewer']),
  at(V, 'control:button#replay-hide', 'hide replay controls', ['controls-shown'], ['replay-viewer']),
  at(V, 'control:button#replay-show', 'show replay controls', ['controls-hidden'], ['replay-viewer']),
  ...same('src/storage/replay-codec.ts', 'ReplayVerdict', ['ok', 'checksum', 'invalid'], 'replay verdict', 'replays-verdict'),
];
