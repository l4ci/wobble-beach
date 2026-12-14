/**
 * Account, admin, replay and online contract: case id -> named states for the account, admin, replay and online catalogs.
 * Status domains come from the exported unions in src/ui/contracts/account.ts (AccountView.status, deletionStatus,
 * AccountSaveView.status, AccountSaveCandidate.source, AdminView.status) and src/config/online-view.ts (OnlineView.phase/pauseRemote,
 * OnlineConnPhase, OnlineFailure) and src/storage/replay-codec.ts (ReplayVerdict); t4-contract.test.ts
 * additionally requires every scanned member of those domains to be mapped to a declared state.
 * Cases whose first state is the mount state can be opened with &verify=off for pristine interaction.
 */
export const REQUIRED_ACCOUNT_CASES: Readonly<Record<string, readonly string[]>> = {
  'account-status': ['idle', 'signed-out', 'sent', 'email', 'error', 'invalid-link', 'wrong-browser', 'wrong-code', 'code-locked', 'code-expired', 'unavailable', 'rate-limited', 'cloud-deleted'],
  'account-code': ['code-field', 'code-wrong', 'code-locked', 'code-busy'],
  'account-session': ['anonymous', 'player', 'tagged', 'tagged-chosen', 'admin', 'disabled', 'invalid-link-form'],
  'account-confirmation': ['pending-confirmation'],
  'account-busy': ['busy'],
  'account-form': ['send', 'resend', 'hidden'],
  'account-deletion': ['request', 'sent', 'final', 'error', 'deleted', 'busy', 'hidden-signed-out'],
  'account-deletion-status': ['idle', 'sent', 'error', 'unavailable', 'rate-limited', 'deleted'],
  'account-save-status': ['disabled', 'signed-out', 'conflict', 'ready', 'pending', 'paused', 'device-bound', 'rate-limited', 'error', 'local-error'],
  'save-conflict-economy-live': ['selection', 'confirm'],
  'admin-bots': ['data', 'sparse', 'none', 'unavailable', 'period-30', 'level-filter'],
  'admin-accounts': ['ready', 'empty', 'last-page', 'idle', 'loading', 'error', 'denied'],
  'admin-tile': ['number', 'zero', 'unavailable', 'size'],
  'admin-home': ['ready', 'loading', 'error', 'denied', 'unavailable'],
  'admin-system': ['ready', 'loading', 'error', 'denied', 'unavailable'],
  'admin-status': ['idle', 'loading', 'ready', 'error', 'denied'],
  'admin-tracking': ['recorded', 'period-30', 'zero', 'unavailable', 'older-server', 'loading', 'error', 'denied'],
  'admin-figures': ['accounts', 'devices', 'storage', 'rooms', 'unavailable-value'],
  'replays-empty': ['empty'],
  'replays-one': ['one'],
  'replays-long': ['long'],
  'replays-list': ['playable', 'offline-notice', 'refused-notice', 'delete-armed', 'delete-ready', 'delete-cancelled'],
  'replays-verdict': ['ok', 'checksum', 'invalid'],
  'replays-share-denied': ['clipboard-denied'],
  'replays-share-too-large': ['too-large'],
  'replays-share-try-later': ['try-later'],
  'replay-viewer': ['paused', 'playing', 'loading', 'seeked', 'marks', 'controls-shown', 'controls-hidden'],
  'online-lobby': ['default', 'custom-rules', 'no-rewards-notice', 'join-disabled', 'join-ready'],
  'online-status-phases': ['idle', 'waiting', 'connecting', 'found', 'failed'],
  'online-status-failures': ['not-found', 'full', 'no-direct', 'version', 'closed', 'room-expired', 'queue-full', 'nobody', 'other', 'event-expired', 'event-unavailable', 'signin', 'ranked', 'unreachable'],
  'online-status-ranked': ['ranked-waiting', 'ranked-waiting-30', 'ranked-rated', 'ranked-unrated', 'ranked-rating-error'],
  'online-status-views': ['quick-searching', 'quick-alternatives', 'host-waiting', 'guest-connecting', 'found-host', 'found-guest'],
  'online-match-phases': ['idle', 'playing', 'paused-local', 'paused-remote', 'reconnecting', 'ended'],
  'online-pause-remote': ['menu', 'focus', 'held', 'can-end'],
  'online-end': ['rematch-available', 'rematch-requested', 'connection-lost', 'error-note', 'no-rewards-notice', 'ranked-no-rematch', 'ranked-rated'],
  'online-end-ranked': ['ranked-again'],
  'online-end-friend': ['add-friend', 'friend-sent', 'friend-refused', 'already-friends', 'request-out'],
  'rating-change': ['gain', 'loss', 'first', 'provisional', 'pending', 'unrated', 'unknown'],
  'online-quick-bar': ['searching', 'found'],
  'online-quick-bar-home': ['searching', 'found'],
  'online-quick-bar-game-over': ['searching', 'found'],
  'online-quick-bar-card': ['searching', 'found'],
};
/** Exported domains whose every scanned member must be mapped (prefix of the candidate key after the file). */
export const STATUS_DOMAIN_PREFIXES = [
  'state:OnlineView.', 'state:OnlineConnPhase.', 'state:OnlineFailure.', 'state:AccountView.', 'state:AccountSaveCandidate.',
  'state:AccountSaveView.', 'state:KontoModel.', 'state:KontoAction.', 'state:AccountDeleteModel.', 'state:AdminView.', 'state:ReplayVerdict.', 'state:StatusModel.',
] as const;
