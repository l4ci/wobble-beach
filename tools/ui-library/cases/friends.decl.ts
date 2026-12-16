import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 33;
const SCREEN_STATES = ['friends-list', 'presence-groups', 'friends-empty', 'friends-empty-invite', 'invite-phone', 'invite-desktop', 'invite-pad-focus', 'requests', 'requests-empty', 'requests-full', 'loading', 'offline', 'remove-confirm', 'signed-out'];
export const caseDecls = [
  kase('friends', ...SCREEN_STATES),
  kase('player-row', 'leaderboard', 'leaderboard-you', 'friend', 'friend-no-look', 'friend-unplayed', 'friend-online', 'friend-match', 'friend-offline', 'request'),
];
export const decl = caseDeclaration(caseDecls);

const F = `${U}friends.ts`;
const XF = 'src/ui/contracts/friends.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  // The friends list (#2326): tabs Friends and Requests over the shared player rows.
  at(F, 'ui-module', 'screen module', ['friends-list'], ['friends']),
  at('src/ui/screens/defs.ts', 'screen:m-friends', 'friends screen', SCREEN_STATES, ['friends']),
  at(F, 'control:button#fr-retry', 'retry button', ['offline'], ['friends']),
  at(F, 'control:button.btn', 'row action button', ['friends-list', 'requests', 'remove-confirm'], ['friends']),
  at(F, 'state:FriendsTab.friends', 'friends tab', ['friends-list', 'friends-empty', 'friends-empty-invite'], ['friends']),
  at(F, 'state:FriendsTab.requests', 'friends tab', ['requests', 'requests-empty', 'requests-full'], ['friends']),
  at(XF, 'state:FriendsView.status.off', 'friends status', ['signed-out'], ['friends']),
  at(XF, 'state:FriendsView.status.loading', 'friends status', ['loading'], ['friends']),
  at(XF, 'state:FriendsView.status.ready', 'friends status', ['friends-list'], ['friends']),
  at(XF, 'state:FriendsView.status.error', 'friends status', ['offline'], ['friends']),
  // Presence (#2327): the friends grouped Online, In a match, Offline, each row with its status dot.
  ...(['online', 'match', 'offline'] as const).map(st => at(F, `registry:PRESENCE_LABEL.${st}`, 'friend status', ['presence-groups'], ['friends'])),
  ...(['online', 'match', 'offline'] as const).map(st => at(F, `registry:PRESENCE_LABEL.${st}`, 'friend status dot', [`friend-${st}`], ['player-row'])),
  // The row both lists share (#2326): the leaderboard's rank and rating, the friend's wobble, level and action.
  at(`${C}player-row.ts`, 'ui-module', 'player row', ['leaderboard', 'friend'], ['player-row']),
  at(`${C}player-row.ts`, 'control:a.lb-name', 'player profile link', ['leaderboard', 'friend'], ['player-row']),
];
