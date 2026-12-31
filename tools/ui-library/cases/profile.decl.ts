import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** The rows of the invite (#1703): matches 0 to 3 of 3 while unpaid, a paid row and a row without a name (deleted or unnamed). */
export const INVITE_ROW_STATES = ['progress-0', 'progress-1', 'progress-2', 'progress-3', 'paid', 'deleted-name'] as const;

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 11;
export const caseDecls = [
  // The menu under the home profile button (#2888), the editor and "New profile".
  kase('profile-menu', 'open', 'switched'),
  kase('profile-menu-guest', 'guest'),
  kase('profile-menu-many', 'many'),
  kase('profile-menu-warn', 'warn'),
  kase('profile-menu-off', 'off'),
  kase('profile-menu-plain', 'plain'),
  kase('profile-new', 'draft', 'rolled'),
  kase('profile-settings', 'settings', 'delete-group'),
  // Who sees the player, in the Account window.
  kase('profile-board', 'board-visible', 'board-picker'),
  kase('profile-friend-requests', 'requests-on', 'requests-off', 'requests-locked'),
  kase('profile-show-status', 'status-on', 'status-off', 'status-locked'),
  kase('profile-board-hidden', 'board-hidden'),
  kase('profile-board-loading', 'board-loading'),
  kase('profile-board-error', 'board-error'),
  kase('profile-board-signed-out', 'board-signed-out'),
  kase('profile-board-country-refused', 'country-refused'),
  kase('profile-board-country-locked', 'country-locked'),
  // Invite friends (#1703): always on the Friends screen, its states and the reward toast.
  kase('profile-invite', 'shown', 'link', 'empty'),
  kase('profile-invite-rows', ...INVITE_ROW_STATES),
  kase('profile-invite-loading', 'loading'),
  kase('profile-invite-error', 'error'),
  kase('profile-invite-signed-out', 'signed-out'),
  kase('profile-invite-purist', 'purist'),
  kase('profile-invite-toast', 'reward', 'opens-friends'),
  kase('profile-delete-confirm', 'idle', 'armed', 'ready', 'cancelled')
];
export const decl = caseDeclaration(caseDecls);

const REF = 'src/ui/screens/referral.ts', REF_VIEW = 'src/ui/contracts/referral.ts';
/** The profile menu, the editor, "New profile", the visibility group and the invite. */
export const obligations: readonly Obligation[] = [
  // Invite friends (#1703): the tab module, its controls (ids carry the host's prefix, so the scan keys them by text), the view status and the profile tab id.
  at(REF, 'ui-module', 'invite on the Friends screen', ['link', 'empty', ...INVITE_ROW_STATES, 'loading', 'error', 'reward'], ['profile-invite', 'profile-invite-rows', 'profile-invite-loading', 'profile-invite-error', 'profile-invite-toast']),
  at(REF, 'control:button~online.status.copy', 'copy invite link', ['link'], ['profile-invite']),
  at(REF, 'control:button~referral.qr', 'opens the QR code of the invite link', ['link'], ['profile-invite']),
  at(REF, 'control:input', 'read-only field of the invite link', ['link'], ['profile-invite']),
  at(REF, 'control:button~referral.share', 'share invite link', ['link'], ['profile-invite']),
  at(REF, 'control:button.ref-retry', 'retry reading the invitations', ['error'], ['profile-invite-error']),
  at(REF_VIEW, 'state:ReferralView.status.loading', 'invitation status', ['loading'], ['profile-invite-loading']),
  at(REF_VIEW, 'state:ReferralView.status.ready', 'invitation status', ['link', 'empty'], ['profile-invite']),
  at(REF_VIEW, 'state:ReferralView.status.error', 'invitation status', ['error'], ['profile-invite-error']),
  at(`${U}profile.ts`, 'ui-module', 'screen module', ['settings'], ['profile-settings']),
  at(`${U}new-profile.ts`, 'ui-module', 'screen module', ['draft'], ['profile-new']),
  at(`${C}profile-menu.ts`, 'ui-module', 'profile menu', ['open', 'guest'], ['profile-menu', 'profile-menu-guest']),
  at(`${C}account-line.ts`, 'ui-module', 'account state in words', ['open', 'guest', 'warn', 'off'], ['profile-menu', 'profile-menu-guest', 'profile-menu-warn', 'profile-menu-off']),
  at(`${C}profile-form.ts`, 'ui-module', 'name and country form', ['settings', 'draft'], ['profile-settings', 'profile-new']),
  at(`${C}profile-form.ts`, 'control:input', 'name field', ['settings', 'draft'], ['profile-settings', 'profile-new']),
  at(`${C}profile-form.ts`, 'control:button.btn', 'random-name button', ['settings', 'draft', 'rolled'], ['profile-settings', 'profile-new']),
  at(`${C}profile-form.ts`, 'control:select', 'country select', ['settings', 'draft', 'country-locked'], ['profile-settings', 'profile-new', 'profile-board-country-locked']),
  at(`${U}profile.ts`, 'control:button#pf-done', 'done button', ['settings'], ['profile-settings']),
  at('src/ui/screens/defs.ts', 'screen:m-newprofile', 'new profile screen', ['draft'], ['profile-new']),
  at(`${U}new-profile.ts`, 'control:button#np-create', 'create button', ['draft'], ['profile-new']),
  ...([['ok', 'open', ''], ['warn', 'warn', '-warn'], ['off', 'off', '-off'], ['local', 'guest', '-guest']] as const).map(([tone, state, kase]) => at(`${C}account-line.ts`, `state:AccountLine.tone.${tone}`, 'account state', [state], [`profile-menu${kase}`])),
  at(`${C}profile-menu.ts`, 'control:button#pm-me', 'own profile row', ['open'], ['profile-menu']),
  at(`${C}profile-menu.ts`, 'control:button.pm-row', 'other profile row', ['open', 'switched', 'many', 'plain'], ['profile-menu', 'profile-menu-many', 'profile-menu-plain']),
  at(`${C}profile-menu.ts`, 'control:button#pm-new', 'new profile row', ['open'], ['profile-menu']),
  at(`${C}profile-menu.ts`, 'control:button#pm-account', 'account row', ['open', 'guest', 'warn', 'off'], ['profile-menu', 'profile-menu-guest', 'profile-menu-warn', 'profile-menu-off']),
  at(`${C}country-select.ts`, 'ui-module', 'country select', ['settings', 'draft'], ['profile-settings', 'profile-new']),
  at(`${C}profile-visibility.ts`, 'ui-module', 'who sees the player', ['board-visible'], ['profile-board']),
  at(`${U}profile.ts`, 'screen:m-profile', 'profile editor', ['settings', 'delete-group', 'country-locked'], ['profile-settings', 'profile-board-country-locked']),
  at(`${C}profile-visibility.ts`, 'control:select#account-profile', 'leaderboard profile select', ['board-picker', 'board-loading', 'board-error'], ['profile-board', 'profile-board-loading', 'profile-board-error']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.off', 'leaderboard status', ['board-signed-out'], ['profile-board-signed-out']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.loading', 'leaderboard status', ['board-loading'], ['profile-board-loading']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.ready', 'leaderboard status', ['board-visible', 'board-hidden'], ['profile-board', 'profile-board-hidden']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.error', 'leaderboard status', ['board-error'], ['profile-board-error']),
];
