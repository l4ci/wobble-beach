import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 16;
export const caseDecls = [
  { id: 'online-event-status', states: ['event-search', 'event-no-opponent', 'event-found'] },
  { id: 'online-event-bar', states: ['event-background', 'event-accept'] },
  { id: 'online-event-end', states: ['event-rematch'] },
  { id: 'online-event-end-expired', states: ['event-new-week'] },
  kase('online-lobby', 'default', 'custom-rules', 'no-rewards-notice', 'join-disabled', 'join-ready'),
  kase('online-status-phases', 'idle', 'ranked-search', 'room-code', 'waiting', 'connecting', 'found', 'failed'),
  kase('online-status-failures', 'not-found', 'full', 'no-direct', 'version', 'closed', 'room-expired', 'queue-full', 'nobody', 'other', 'event-expired', 'event-unavailable', 'ranked', 'unreachable', 'signin'),
  kase('online-status-ranked', 'ranked-waiting', 'ranked-waiting-30', 'ranked-rated', 'ranked-unrated', 'ranked-rating-error'),
  kase('online-status-views', 'quick-searching', 'quick-alternatives', 'host-waiting', 'guest-connecting', 'found-host', 'found-guest'),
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
  kase('online-turn-unavailable', 'relay-unavailable'),
  kase('online-end-ranked', 'ranked-again'),
  kase('online-end-departure', 'departure-win', 'departure-loss'),
  kase('online-end-afk', 'scored-win', 'scored-loss', 'unscored-untouched', 'unscored-simultaneous'),
  kase('online-end-reasons', 'over', 'desync', 'disconnected', 'abandoned', 'left', 'scoreless', 'simultaneous', 'forfeit', 'afk')
];
export const decl = caseDeclaration(caseDecls);
