import { caseDeclaration, kase } from '../case-declaration.ts';
import { U, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** The rows of the invite tab (#1703): matches 0 to 3 of 3 while unpaid, a paid row and a row without a name (deleted or unnamed). */
export const INVITE_ROW_STATES = ['progress-0', 'progress-1', 'progress-2', 'progress-3', 'paid', 'deleted-name'] as const;

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 11;
export const caseDecls = [
  kase('profile-settings', 'settings', 'tabs-hidden', 'delete-group', 'delete-left', 'next-milestone'),
  kase('profile-tabs', 'tabs-visible', 'settings', 'account'),
  kase('profile-purist', 'no-level-head', 'no-stats-button'),
  kase('profile-board', 'board-visible', 'board-picker', 'board-help'),
  kase('profile-friend-requests', 'requests-on', 'requests-off', 'requests-locked'),
  kase('profile-show-status', 'status-on', 'status-off', 'status-locked'),
  kase('profile-board-hidden', 'board-hidden'),
  kase('profile-board-loading', 'board-loading'),
  kase('profile-board-error', 'board-error'),
  kase('profile-board-signed-out', 'board-signed-out'),
  kase('profile-board-country-locked', 'country-locked', 'country-locked-toast'),
  kase('profile-rank', 'default', 'focus'),
  kase('profile-rank-inactive', 'inactive'),
  // Invite friends (#1703): the invite tab next to Konto, its states and the reward toast.
  kase('profile-invite', 'tab-visible', 'link', 'empty'),
  kase('profile-invite-rows', ...INVITE_ROW_STATES),
  kase('profile-invite-loading', 'loading'),
  kase('profile-invite-error', 'error'),
  kase('profile-invite-signed-out', 'signed-out'),
  kase('profile-invite-purist', 'purist'),
  kase('profile-invite-toast', 'reward', 'opens-tab', 'closed-in-place'),
  kase('profile-delete-confirm', 'idle', 'armed', 'ready', 'cancelled')
];
export const decl = caseDeclaration(caseDecls);

const REF = 'src/ui/screens/referral.ts', REF_VIEW = 'src/ui/contracts/referral.ts';
/** The profile screen: its tabs, leaderboard group and invite tab. */
export const obligations: readonly Obligation[] = [
  // Invite friends (#1703): the tab module, its controls (ids carry the host's prefix, so the scan keys them by text), the view status and the profile tab id.
  at(REF, 'ui-module', 'invite tab of the profile', ['link', 'empty', ...INVITE_ROW_STATES, 'loading', 'error', 'reward'], ['profile-invite', 'profile-invite-rows', 'profile-invite-loading', 'profile-invite-error', 'profile-invite-toast']),
  at(REF, 'control:button~referral.copy', 'copy invite link', ['link'], ['profile-invite']),
  at(REF, 'control:button~referral.share', 'share invite link', ['link'], ['profile-invite']),
  at(REF, 'control:button.ref-retry', 'retry reading the invitations', ['error'], ['profile-invite-error']),
  at(REF_VIEW, 'state:ReferralView.status.loading', 'invitation status', ['loading'], ['profile-invite-loading']),
  at(REF_VIEW, 'state:ReferralView.status.ready', 'invitation status', ['link', 'empty'], ['profile-invite']),
  at(REF_VIEW, 'state:ReferralView.status.error', 'invitation status', ['error'], ['profile-invite-error']),
  at('src/ui/screens/profile.ts', 'state:ProfileTab.invite', 'profile tab', ['tab-visible', 'signed-out', 'purist'], ['profile-invite', 'profile-invite-signed-out', 'profile-invite-purist']),
  ...([['profile', 'profile-settings', 'settings']] as const).map(([file, kase, state]) => at(`${U}${file}.ts`, 'ui-module', 'screen module', [state], [kase])),
  at(`${U}profile.ts`, 'screen:m-profile', 'profile screen', ['settings', 'account', 'tabs-visible', 'no-level-head'], ['profile-settings', 'profile-tabs', 'profile-purist']),
  ...same(`${U}profile.ts`, 'ProfileTab', ['settings', 'account'], 'profile tab', 'profile-tabs'),
  at(`${U}profile.ts`, 'control:input#pf-name', 'name field', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:button#pf-rnd', 'random-name button', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:select#pf-country', 'country select', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:select#pf-board-profile', 'leaderboard profile select', ['board-picker', 'board-loading', 'board-error'], ['profile-board', 'profile-board-loading', 'profile-board-error']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.off', 'leaderboard status', ['board-signed-out'], ['profile-board-signed-out']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.loading', 'leaderboard status', ['board-loading'], ['profile-board-loading']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.ready', 'leaderboard status', ['board-visible', 'board-hidden'], ['profile-board', 'profile-board-hidden']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.error', 'leaderboard status', ['board-error'], ['profile-board-error']),
  at(`${U}profile.ts`, 'control:button#pf-rank', 'header rank button', ['default', 'focus', 'inactive'], ['profile-rank', 'profile-rank-inactive']),
];
