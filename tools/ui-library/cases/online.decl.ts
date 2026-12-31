import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 16;
export const caseDecls = [
  { id: 'online-event-status', states: ['event-search', 'event-no-opponent', 'event-found'] },
  { id: 'online-event-bar', states: ['event-background', 'event-accept'] },
  { id: 'online-event-end', states: ['event-rematch'] },
  { id: 'online-event-end-expired', states: ['event-new-week'] },
  kase('online-lobby', 'default', 'custom-rules', 'no-rewards-notice', 'join-disabled', 'join-ready'),
  kase('online-lobby-spectators', 'spectators-friends', 'spectators-none', 'spectators-standard'),
  kase('online-status-spectators', 'guest-friends', 'guest-none', 'host-none'),
  kase('online-status-phases', 'idle', 'ranked-search', 'room-code', 'waiting', 'connecting', 'found', 'failed'),
  kase('online-status-failures', 'not-found', 'full', 'no-direct', 'version', 'closed', 'room-expired', 'queue-full', 'nobody', 'other', 'event-expired', 'event-unavailable', 'ranked', 'ranked-turbo', 'unreachable', 'signin', 'replaced'),
  kase('online-status-ranked-mode', 'search-classic', 'search-turbo', 'turbo-unrated', 'classic-waits', 'turbo-waits', 'classic-waits-30', 'found-turbo'),
  kase('online-status-ranked', 'ranked-waiting', 'ranked-waiting-30', 'ranked-rated', 'ranked-unrated', 'ranked-rating-error'),
  kase('online-status-views', 'quick-searching', 'quick-alternatives', 'host-waiting', 'guest-connecting', 'guest-host-away', 'found-host', 'found-guest', 'private-waiting', 'private-connecting', 'private-found', 'private-found-guest'),
  kase('online-match-phases', 'idle', 'playing', 'paused-local', 'paused-remote', 'reconnecting', 'ended'),
  kase('online-pause-remote', 'menu', 'focus', 'held', 'can-end'),
  kase('online-end', 'rematch-available', 'rematch-requested', 'connection-lost', 'error-note', 'no-rewards-notice', 'ranked-no-rematch', 'match-lost', 'aborted', 'ranked-rated'),
  kase('rule-pills', 'none', 'turbo', 'best-of', 'custom', 'all-standard', 'some-changed', 'long-locale', 'late-rules'),
  kase('rating-change', 'gain', 'loss', 'first', 'provisional', 'pending', 'unrated', 'unknown'),
  kase('online-quick-bar', 'searching', 'found'),
  kase('online-quick-bar-home', 'searching', 'found'),
  kase('online-quick-bar-game-over', 'searching', 'found'),
  kase('online-quick-bar-card', 'searching', 'found'),
  kase('online-afk-warning', 'self', 'other', 'both', 'paused-owned', 'hidden'),
  kase('online-turn-unavailable', 'relay-unavailable', 'relay-limited'),
  kase('online-end-ranked-mode', 'classic', 'turbo'),
  kase('online-end-ranked', 'ranked-again'),
  kase('online-end-figures', 'win', 'loss', 'purist', 'no-result'),
  kase('online-end-friend', 'add-friend', 'friend-sent', 'friend-refused', 'already-friends', 'request-out'),
  kase('online-end-departure', 'departure-win', 'departure-loss'),
  kase('online-end-give-up', 'gave-up-points', 'gave-up-nothing', 'peer-gave-up-win', 'peer-gave-up-nothing', 'gave-up-rematch-asked', 'gave-up-ranked'),
  kase('online-end-afk', 'scored-win', 'scored-loss', 'unscored-untouched', 'unscored-simultaneous'),
  kase('online-end-reasons', 'over', 'desync', 'disconnected', 'abandoned', 'left', 'gaveUp', 'peerGaveUp', 'scoreless', 'simultaneous', 'forfeit', 'afk')
];
export const decl = caseDeclaration(caseDecls);

const L = `${U}online-lobby.ts`;
const S = `${U}online-status.ts`;
const P = `${U}online-pause.ts`;
const Q = `${U}online-quick-bar.ts`;
const E = `${U}online-end.ts`;
const OV = 'src/config/online-view.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${U}online-status.ts`, 'ui-module', 'online status module', ['idle', 'event-search', 'event-no-opponent', 'event-found', 'private-waiting', 'private-connecting', 'private-found', 'private-found-guest'], ['online-status-phases', 'online-event-status', 'online-status-views']),
  at(`${U}online-quick-bar.ts`, 'ui-module', 'background search module', ['searching', 'found', 'event-background', 'event-accept'], ['online-quick-bar', 'online-quick-bar-home', 'online-quick-bar-game-over', 'online-quick-bar-card', 'online-event-bar']),
  at(`${U}online-end.ts`, 'ui-module', 'online end module', ['rematch-available', 'event-rematch', 'event-new-week'], ['online-end', 'online-event-end', 'online-event-end-expired']),
  at('src/ui/screens/defs.ts', 'screen:online-end', 'online end screen', ['rematch-available'], ['online-end']),
  ...([['online-lobby', 'online-lobby', 'default'], ['online-pause', 'online-pause-remote', 'menu']] as const).map(([file, kase, state]) => at(`${U}${file}.ts`, 'ui-module', 'screen module', [state], [kase])),
  ...([['rating-change', 'rating-change', 'gain'], ['spectator-choice', 'online-lobby-spectators', 'spectators-friends'], ['rule-pills', 'rule-pills', 'turbo']] as const).map(([file, kase, state]) => at(`${C}${file}.ts`, 'ui-module', 'component module', [state], [kase])),
  at(L, 'screen:m-online', 'online lobby', ['default', 'custom-rules'], ['online-lobby']),
  at(L, 'control:button#ol-create', 'primary button', ['default', 'custom-rules'], ['online-lobby']),
  at(L, 'control:input#ol-code', 'code field', ['join-disabled', 'join-ready'], ['online-lobby']),
  at(L, 'control:button#ol-join', 'primary button', ['join-disabled', 'join-ready'], ['online-lobby']),
  at(S, 'screen:m-online-status', 'online status', ['idle', 'ranked-search', 'room-code', 'waiting', 'connecting', 'found', 'failed'], ['online-status-phases']),
  at(S, 'control:button#os-start', 'primary button', ['found-host', 'found-guest'], ['online-status-views']),
  at(S, 'control:button#os-share', 'primary button', ['quick-alternatives', 'host-waiting'], ['online-status-views']),
  at(S, 'control:button#os-standard', 'Standard quick match', ['event-search', 'event-no-opponent', 'event-found'], ['online-event-status']),
  at(S, 'control:button#os-bot', 'button', ['quick-alternatives', 'no-direct', 'nobody'], ['online-status-views', 'online-status-failures']),
  at(S, 'control:button#os-reload', 'primary button', ['version'], ['online-status-failures']),
  at(S, 'control:button#os-quick-instead', 'Quick instead', ['ranked-waiting-30', 'not-found', 'full', 'closed', 'room-expired', 'nobody', 'event-expired', 'event-unavailable', 'signin'], ['online-status-ranked', 'online-status-failures']),
  at(S, 'control:button#os-switch', 'primary button', ['classic-waits', 'turbo-waits', 'classic-waits-30'], ['online-status-ranked-mode']),
  at(S, 'control:button#os-classic', 'primary button', ['ranked-turbo'], ['online-status-failures']),
  at(S, 'control:button#os-signin', 'primary button', ['signin'], ['online-status-failures']),
  at(S, 'control:button#os-retry', 'primary button', ['unreachable', 'no-direct', 'queue-full', 'other', 'ranked'], ['online-status-failures']),
  at(P, 'control:button#op-end', 'overlay button', ['can-end'], ['online-pause-remote']),
  at(Q, 'control:button#oq-play', 'overlay button', ['found'], ['online-quick-bar', 'online-quick-bar-home', 'online-quick-bar-game-over', 'online-quick-bar-card']),
  at(Q, 'control:button#oq-cancel', 'overlay button', ['searching', 'found'], ['online-quick-bar', 'online-quick-bar-home', 'online-quick-bar-game-over', 'online-quick-bar-card']),
  at(E, 'control:button#oe-rematch', 'overlay button', ['rematch-available', 'rematch-requested', 'connection-lost', 'ranked-no-rematch'], ['online-end']),
  at(E, 'control:button#oe-rematch', 'overlay button', ['ranked-again'], ['online-end-ranked']),
  at(E, 'control:button#oe-newroom', 'overlay button', ['connection-lost'], ['online-end']),
  // Add friend (#2326) for an account opponent with a confirmed public id.
  at(E, 'control:button#oe-friend', 'overlay button', ['add-friend', 'friend-sent', 'friend-refused', 'request-out'], ['online-end-friend']),
  at(E, 'control:button#oe-leave', 'overlay button', ['rematch-available'], ['online-end']),
  at(E, 'state:OnlineEndResult.win', 'ribbon: win', ['rematch-available', 'ranked-rated', 'departure-win', 'scored-win', 'peer-gave-up-win'], ['online-end', 'online-end-departure', 'online-end-afk', 'online-end-give-up']),
  at(E, 'state:OnlineEndResult.loss', 'ribbon: loss', ['match-lost', 'departure-loss', 'scored-loss', 'gave-up-points'], ['online-end', 'online-end-departure', 'online-end-afk', 'online-end-give-up']),
  at(E, 'state:OnlineEndResult.void', 'ribbon: no result', ['aborted', 'unscored-untouched', 'gave-up-nothing'], ['online-end', 'online-end-afk', 'online-end-give-up']),
  ...same(S, 'StatusModel.kind', ['idle', 'waiting', 'connecting', 'found', 'failed'], 'status kind', 'online-status-phases'),
  ...same(OV, 'OnlineConnPhase', ['idle', 'waiting', 'connecting', 'found', 'failed'], 'connection phase', 'online-status-phases'),
  ...same(OV, 'OnlineFailure', ['not-found', 'full', 'no-direct', 'version', 'closed', 'room-expired', 'queue-full', 'nobody', 'other', 'event-expired', 'event-unavailable', 'ranked', 'ranked-turbo', 'signin', 'unreachable', 'replaced'], 'connection failure', 'online-status-failures'),
  at(OV, 'state:TurnRefusal.global', 'relay refusal', ['relay-unavailable'], ['online-turn-unavailable']),
  at(OV, 'state:TurnRefusal.address', 'relay refusal', ['relay-limited'], ['online-turn-unavailable']),
  ...same(OV, 'OnlineView.phase', ['idle', 'playing', 'paused-local', 'paused-remote', 'reconnecting', 'ended'], 'match phase', 'online-match-phases'),
  ...same(OV, 'OnlineView.pauseRemote', ['menu', 'focus'], 'remote pause reason', 'online-pause-remote'),
  ...same(OV, 'OnlineEndReason', ['forfeit', 'scoreless', 'simultaneous', 'over', 'afk', 'desync', 'abandoned', 'disconnected', 'left', 'gaveUp', 'peerGaveUp'], 'session end reason', 'online-end-reasons'),
  at(`${U}online-status.ts`, 'control:input#os-url-box', 'readonly field', ['host-waiting'], ['online-status-views']),
  at(`${U}online-status.ts`, 'control:button#os-copy', 'button', ['host-waiting'], ['online-status-views']),
];
