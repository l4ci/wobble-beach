import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';
import { NUMBER_FIELDS } from '../../../src/ui/screens/admin-number-fields.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 13;
export const caseDecls = [
  kase('account-status', 'idle', 'signed-out', 'sent', 'email', 'error', 'invalid-link', 'wrong-browser', 'wrong-code', 'code-locked', 'code-expired', 'unavailable', 'rate-limited', 'cloud-deleted'),
  kase('account-sign-out-refused', 'save-choice-pending'),
  kase('account-code', 'code-field', 'code-wrong', 'code-locked', 'code-busy'),
  kase('account-session', 'anonymous', 'player', 'tagged', 'tagged-chosen', 'admin', 'disabled', 'invalid-link-form'),
  kase('account-form', 'send', 'resend', 'hidden'),
  kase('account-confirmation', 'pending-confirmation'),
  kase('account-busy', 'busy'),
  kase('account-sign-out-others', 'closed', 'request', 'request-failed', 'code-locked', 'code-expired', 'code', 'wrong-code', 'rate-limited', 'code-failed', 'unknown-result', 'refused-after-unknown', 'busy', 'done', 'hidden-signed-out'),
  kase('account-deletion', 'request', 'sent', 'final', 'error', 'deleted', 'busy', 'hidden-signed-out'),
  kase('account-deletion-status', 'idle', 'sent', 'error', 'unavailable', 'rate-limited', 'deleted'),
  kase('account-save-status', 'disabled', 'signed-out', 'conflict', 'ready', 'pending', 'paused', 'device-bound', 'rate-limited', 'error', 'local-error'),
  kase('save-conflict', 'selection', 'confirm', 'tab'),
  kase('save-conflict-economy-live', 'selection', 'confirm'),
  kase('admin-bots', 'data', 'sparse', 'none', 'unavailable', 'period-30', 'level-filter'),
  kase('admin-accounts', 'ready', 'linked-name', 'hidden-name', 'no-name', 'older-server', 'empty', 'last-page', 'idle', 'loading', 'error', 'denied', 'rate-limited'),
  kase('admin-connections', 'ready', 'limit-reached', 'fault', 'no-key', 'starting', 'own-limit-reached', 'own-fault', 'own-no-key', 'own-starting', 'own-only', 'no-relay', 'few-connections', 'small-amount', 'empty', 'all-reasons', 'other-reason', 'idle', 'loading', 'error', 'rate-limited', 'denied'),
  kase('admin-numbers', 'ready', 'changed', 'out-of-range', 'one-to-standard', 'discarded'),
  kase('trial-bar', 'new-numbers', 'current-numbers'),
  kase('admin-playtest', 'ready', 'loading-more', 'last-page', 'filtered', 'long-comments', 'no-comments', 'empty', 'votes-off', 'idle', 'loading', 'error', 'rate-limited', 'denied'),
  kase('admin-tile', 'number', 'zero', 'unavailable', 'size', 'word'),
  kase('admin-home', 'ready', 'loading', 'error', 'denied', 'unavailable'),
  kase('admin-system', 'ready', 'loading', 'error', 'denied', 'unavailable', 'rooms-chart', 'rooms-table'),
  kase('admin-tracking', 'recorded', 'period-30', 'zero', 'unavailable', 'older-server', 'loading', 'error', 'denied', 'charts', 'mode-line'),
  kase('admin-status', 'idle', 'loading', 'ready', 'error', 'denied', 'rate-limited'),
  kase('admin-figures', 'accounts', 'devices', 'storage', 'rooms', 'unavailable-value', 'growth')
];
export const decl = caseDeclaration(caseDecls);

const A = `${U}account.ts`;
const M = `${U}admin.ts`;
const XA = 'src/ui/contracts/account.ts';
const XM = 'src/ui/contracts/admin.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['account', 'account-session', 'anonymous'], ['admin', 'admin-status', 'ready']] as const).map(([file, kase, state]) => at(`${U}${file}.ts`, 'ui-module', 'screen module', [state], [kase])),
  ...([['collection-summary', 'save-conflict', 'selection'], ['save-conflict', 'save-conflict', 'selection'], ['login-code', 'account-code', 'code-field'], ['sign-out-others', 'account-sign-out-others', 'code']] as const).map(([file, kase, state]) => at(`${C}${file}.ts`, 'ui-module', 'component module', [state], [kase])),
  at('src/ui/screens/defs.ts', 'screen:m-account', 'account window', ['anonymous', 'player', 'tagged'], ['account-session']),
  at(A, 'control:input#account-email', 'email field', ['anonymous', 'disabled', 'busy'], ['account-session', 'account-busy']),
  at(A, 'control:button#account-send', 'submit button', ['anonymous', 'invalid-link-form', 'busy'], ['account-session', 'account-busy']),
  at(A, 'control:button#account-tag-copy', 'copy own player tag', ['tagged'], ['account-session']),
  at(A, 'control:button#account-logout', 'button', ['player', 'admin', 'busy'], ['account-session', 'account-busy']),
  at(A, 'control:button.btn', 'status action button', ['pending-confirmation', 'device-bound', 'disabled', 'paused'], ['account-confirmation', 'account-save-status']),
  ...[['confirm', 'pending-confirmation', 'account-confirmation'], ['connect', 'device-bound', 'account-save-status'], ['reactivate', 'disabled', 'account-save-status'], ['refresh', 'paused', 'account-save-status'], ['resolve', 'conflict', 'account-save-status']]
    .map(([action, state, kase]) => at(A, `state:KontoAction.${action}`, 'status action', [state], [kase])),
  ...same(A, 'KontoModel.form', ['hidden', 'send', 'resend'], 'e-mail form mode', 'account-form'),
  ...same(A, 'AccountDeleteModel.stage', ['request', 'sent', 'final', 'deleted', 'error'], 'deletion stage', 'account-deletion'),
  at(`${C}sign-out-others.ts`, 'control:button~account.others.link', 'link that opens the box', ['closed', 'busy'], ['account-sign-out-others']),
  at(`${C}sign-out-others.ts`, 'control:input.lc-input', 'sign-out code field', ['code', 'wrong-code', 'unknown-result'], ['account-sign-out-others']),
  at(`${C}sign-out-others.ts`, 'control:button', 'cancel or hide button', ['request', 'code', 'done'], ['account-sign-out-others']),
  at(`${C}sign-out-others.ts`, 'control:button.danger', 'request or final button', ['request', 'code', 'unknown-result', 'busy'], ['account-sign-out-others']),
  ...same(`${C}sign-out-others.ts`, 'SignOutOthersModel.stage', ['request', 'code', 'done'], 'sign-out-others stage', 'account-sign-out-others'),
  ...([['idle', 'closed'], ['code', 'code'], ['done', 'done']] as const).map(([stage, state]) => at(XA, `state:SignOutOthersView.stage.${stage}`, 'sign-out-others stage', [state], ['account-sign-out-others'])),
  ...([['failed', 'request-failed'], ['rate-limited', 'rate-limited'], ['wrong-code', 'wrong-code'], ['code-locked', 'code-locked'], ['code-expired', 'code-expired'], ['unknown', 'unknown-result']] as const).map(([problem, state]) => at(XA, `state:SignOutOthersView.problem.${problem}`, 'sign-out-others problem', [state], ['account-sign-out-others'])),
  at('src/ui/screens/defs.ts', 'screen:m-admin', 'admin screen', ['idle', 'loading', 'ready', 'error', 'denied', 'rate-limited'], ['admin-status', 'admin-tracking']),
  at(`${U}admin-bots.ts`, 'control:button#admin-bots-level-', 'chart difficulty filter', ['data', 'level-filter'], ['admin-bots']),
  at(`${U}admin-bots.ts`, 'ui-module', 'bot aggregates renderer', ['data', 'sparse', 'none', 'unavailable'], ['admin-bots']),
  at(`${U}admin-connections.ts`, 'ui-module', 'relay and connection totals', ['ready', 'limit-reached', 'own-limit-reached', 'few-connections', 'empty'], ['admin-connections']),
  at(`${C}admin-tile.ts`, 'ui-module', 'number tile', ['number', 'zero', 'unavailable', 'size', 'word'], ['admin-tile']),
  at(`${U}admin-playtest.ts`, 'control:button.chip', 'controls and match filter', ['ready', 'filtered'], ['admin-playtest']),
  at(`${U}admin-playtest.ts`, 'control:button#admin-playtest-next', 'next page of comments', ['ready', 'loading-more', 'last-page'], ['admin-playtest']),
  at(`${U}admin-playtest.ts`, 'ui-module', 'votes and comments renderer', ['ready', 'long-comments', 'no-comments', 'empty', 'votes-off'], ['admin-playtest']),
  at(`${U}admin-numbers.ts`, 'ui-module', 'numbers of the playtest moves', ['ready', 'changed', 'out-of-range'], ['admin-numbers']),
  at(`${U}admin-number-fields.ts`, 'ui-module', 'units, ranges and changes of the numbers', ['ready', 'changed', 'out-of-range'], ['admin-numbers']),
  at(`${U}admin-numbers.ts`, 'control:button~admin.numbers.standard', 'one number to standard', ['changed', 'one-to-standard'], ['admin-numbers']),
  at(`${U}admin-numbers.ts`, 'control:button#admin-numbers-discard', 'undo all changes', ['changed', 'discarded'], ['admin-numbers']),
  at(`${U}admin-numbers.ts`, 'control:button#admin-numbers-try', 'trial match', ['ready', 'out-of-range'], ['admin-numbers']),
  ...['control:input', 'control:input#an-'].map(c => at(`${U}admin-numbers.ts`, c, 'slider and field of a number', ['ready', 'changed', 'out-of-range'], ['admin-numbers'])),
  ...NUMBER_FIELDS.map(f => at(`${U}admin-number-fields.ts`, `registry:NUMBER_FIELDS.${f.id}`, 'number of a move', ['ready'], ['admin-numbers'])),
  ...['height', 'run', 'hit', 'half'].map(h => at(`${U}admin-number-fields.ts`, `state:NumberHint.${h}`, 'what 100 % means', ['ready'], ['admin-numbers'])),
  at(`${U}admin-playtest.ts`, 'control:button~admin.playtest. Tab', 'numbers or votes', ['ready'], ['admin-numbers', 'admin-playtest']),
  ...([['typed', 'new-numbers'], ['now', 'current-numbers']] as const).map(([plays, state]) => at('src/ui/contracts/playtest.ts', `state:TrialNumbers.plays.${plays}`, 'numbers of a trial', [state], ['trial-bar'])),
  at(`${U}trial-bar.ts`, 'ui-module', 'bar over a trial match', ['new-numbers', 'current-numbers'], ['trial-bar']),
  at(`${U}trial-bar.ts`, 'control:button#trial-bar-swap', 'the other numbers', ['new-numbers', 'current-numbers'], ['trial-bar']),
  at(`${U}trial-bar.ts`, 'control:button#trial-bar-back', 'back to the page', ['new-numbers'], ['trial-bar']),
  at('src/ui/components/thumb-icon.ts', 'ui-module', 'thumb icon', ['ready'], ['admin-playtest']),
  at(M, 'control:button#admin-go-statistics', 'Home link', ['ready', 'unavailable'], ['admin-home']),
  at(M, 'control:button#admin-period-7', 'period selection', ['recorded'], ['admin-tracking']),
  at(M, 'control:button#admin-period-30', 'period selection', ['period-30'], ['admin-tracking']),
  at(M, 'control:button#admin-refresh', 'button', ['ready', 'loading', 'denied', 'rate-limited'], ['admin-status']),
  at(M, 'control:a', 'published player profile link', ['linked-name', 'hidden-name', 'no-name', 'older-server'], ['admin-accounts']),
  at(M, 'control:button#admin-accounts-next', 'next account page', ['ready', 'last-page', 'loading', 'denied', 'rate-limited'], ['admin-accounts']),
  ...same(XA, 'AccountView.status', ['idle', 'signed-out', 'sent', 'email', 'error', 'invalid-link', 'wrong-browser', 'wrong-code', 'code-locked', 'code-expired', 'unavailable', 'rate-limited', 'cloud-deleted'], 'account status', 'account-status'),
  ...same(XA, 'AccountView.status', ['save-choice-pending'], 'logout refusal', 'account-sign-out-refused'),
  ...same(XA, 'AccountView.deletionStatus', ['idle', 'sent', 'error', 'unavailable', 'rate-limited', 'deleted'], 'deletion status', 'account-deletion-status'),
  at(XA, 'state:AccountSaveCandidate.source.local', 'save source', ['selection'], ['save-conflict']),
  at(XA, 'state:AccountSaveCandidate.source.account', 'save source', ['selection'], ['save-conflict']),
  at(XA, 'state:AccountSaveCandidate.source.tab', 'save source', ['tab'], ['save-conflict']),
  at(XA, 'state:AccountSaveReply.economy.live', 'economy of a save reply (#1347)', ['selection'], ['save-conflict-economy-live']),
  at(XA, 'state:AccountSaveReply.economy.shadow', 'economy of a save reply (#1347)', ['selection'], ['save-conflict']),
  at(`${C}save-conflict.ts`, 'control:button.btn', 'keep button', ['selection', 'tab'], ['save-conflict']),
  at(`${C}save-conflict.ts`, 'control:button[data-act=later]', 'later button', ['selection'], ['save-conflict']),
  at(`${C}save-conflict.ts`, 'control:button[data-act=back]', 'back button', ['confirm'], ['save-conflict']),
  at(`${C}save-conflict.ts`, 'control:button[data-act=confirm]', 'confirm button', ['confirm'], ['save-conflict']),
  ...same(XA, 'AccountSaveView.status', ['disabled', 'signed-out', 'conflict', 'ready', 'pending', 'paused', 'device-bound', 'rate-limited', 'error', 'local-error'], 'cloud save status', 'account-save-status'),
  ...same(XM, 'AdminView.accountsStatus', ['idle', 'loading', 'ready', 'error', 'denied', 'rate-limited'], 'account list status', 'admin-accounts'),
  ...same(XM, 'AdminView.playtestStatus', ['idle', 'loading', 'ready', 'error', 'denied', 'rate-limited'], 'playtest status', 'admin-playtest'),
  ...same(XM, 'AdminView.connectionsStatus', ['idle', 'loading', 'ready', 'error', 'denied', 'rate-limited'], 'connections status', 'admin-connections'),
  ...same(XM, 'AdminView.status', ['idle', 'loading', 'ready', 'error', 'denied', 'rate-limited'], 'admin status', 'admin-status'),
  // Label lists moved into ui/text-keys.ts so their text keys are checked; each list is still rendered by its screen.
  ...([['cloudflare-ok', 'ready'], ['cloudflare-starting', 'starting'], ['cloudflare-failing', 'fault'], ['cloudflare-no-key', 'no-key'], ['cloudflare-used-up', 'limit-reached'], ['own-starting', 'own-starting'], ['own-failing', 'own-fault'], ['own-no-key', 'own-no-key'], ['own-used-up', 'own-limit-reached'], ['own', 'own-only'], ['none', 'no-relay']] as const)
    .map(([name, state]) => at('src/ui/text-keys.ts', `registry:RELAY_STATES.${name}`, 'what the relays do', [state], ['admin-connections'])),
  ...(['controls', 'match', 'all', 'keyboard', 'touch', 'gamepad', 'bot', 'online', 'crouch', 'spike', 'dive'] as const).map(n => at('src/ui/text-keys.ts', `registry:ADMIN_PLAYTEST_NAMES.${n}`, 'names of moves, controls and matches', ['ready'], ['admin-playtest'])),
  ...(['accounts', 'devices', 'storage'] as const).map(group => at('src/ui/text-keys.ts', `registry:ADMIN_FIELDS.${group}`, 'admin figure rows', [group], ['admin-figures'])),
];
