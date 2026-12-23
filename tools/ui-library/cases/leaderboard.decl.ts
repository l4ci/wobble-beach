import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 14;
export const caseDecls = [
  kase('leaderboard', 'off', 'guest', 'loading', 'error', 'empty', 'ready', 'outside', 'no-entry', 'unrated', 'inactive', 'tie', 'long-name', 'medals', 'reloading', 'place-40', 'scopes', 'scope-country', 'scope-fallback', 'rules-help'),
  kase('leaderboard-hidden', 'hidden', 'hide-help'),
  kase('player', 'public', 'private', 'not-found', 'loading', 'offline'),
  kase('own-profile', 'public', 'private', 'friends', 'guest', 'no-matches', 'purist'),
  kase('player-friends', 'add-friend', 'request-sent', 'accept-request', 'friends-mark', 'friend-unplayed', 'friends-only', 'friends-only-add', 'self'),
];
export const decl = caseDeclaration(caseDecls);

const LB = `${U}leaderboard.ts`;
const XL = 'src/ui/contracts/leaderboard.ts';
const PLAYER_STATES = ['public', 'private', 'not-found', 'loading', 'offline'];
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${U}leaderboard.ts`, 'ui-module', 'screen module', ['ready'], ['leaderboard']),
  // Leaderboard (#1334): every LeaderboardView status has a same-named state of the leaderboard case.
  at('src/ui/screens/defs.ts', 'screen:m-leaderboard', 'leaderboard screen', ['off', 'guest', 'loading', 'error', 'empty', 'ready', 'outside', 'no-entry', 'unrated', 'inactive', 'tie', 'long-name', 'scopes', 'scope-country', 'scope-fallback', 'rules-help', 'hidden'], ['leaderboard', 'leaderboard-hidden']),
  at(LB, 'control:button#lb-retry', 'retry button', ['error'], ['leaderboard']),
  // The shared empty state (#2614) with the trophy: no account server, and an empty board.
  at(`${C}empty-state.ts`, 'state:EmptyStateIconId.achievement:trophy', 'empty state icon', ['off', 'empty'], ['leaderboard']),
  // A guest's Sign in (#2322), in place of the own line.
  at(LB, 'control:button#lb-signin', 'sign-in button', ['guest'], ['leaderboard']),
  // Regional boards (#1699): the selected scope, with the fallback to Global when the selected board is gone.
  at(XL, 'state:LeaderboardScope.global', 'leaderboard scope', ['scopes', 'scope-fallback'], ['leaderboard']),
  at(XL, 'state:LeaderboardScope.continent', 'leaderboard scope', ['scopes'], ['leaderboard']),
  at(XL, 'state:LeaderboardScope.country', 'leaderboard scope', ['scope-country'], ['leaderboard']),
  ...same(XL, 'LeaderboardView.status', ['off', 'loading', 'ready', 'error'], 'leaderboard status', 'leaderboard'),
  // Public player profile (#2325): the screen opened from a leaderboard name, and the card in every state it can show.
  at(`${U}player.ts`, 'ui-module', 'screen module', ['public'], ['player']),
  at('src/ui/screens/defs.ts', 'screen:m-player', 'player screen', PLAYER_STATES, ['player']),
  at(`${C}profile-card.ts`, 'ui-module', 'profile card', PLAYER_STATES, ['player']),
  at(`${C}profile-card.ts`, 'control:button.pcard-retry', 'retry button', ['offline'], ['player']),
  // The own profile card (#2325 T4), opened by the home profile pill: signed in public or private, guest, no matches yet, Purist.
  at(`${U}own-profile.ts`, 'ui-module', 'screen module', ['public', 'guest'], ['own-profile']),
  at('src/ui/screens/defs.ts', 'screen:m-me', 'own profile screen', ['public', 'private', 'guest', 'no-matches', 'purist'], ['own-profile']),
  at(`${U}own-profile.ts`, 'control:button#me-edit', 'edit profile button', ['public', 'guest'], ['own-profile']),
  at(`${U}own-profile.ts`, 'control:button#me-stats', 'all statistics button', ['public', 'guest'], ['own-profile']),
  at(`${U}own-profile.ts`, 'control:button#me-share', 'share link button', ['public', 'private', 'friends'], ['own-profile']),
  // Friend actions on a player's page (#2326): by relation, and the private card of a Friends profile.
  at(`${C}friend-action.ts`, 'ui-module', 'friend action', ['add-friend', 'request-sent', 'accept-request', 'friends-mark'], ['player-friends']),
  at(`${C}friend-action.ts`, 'control:button.btn', 'friend action button', ['add-friend', 'request-sent', 'accept-request'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.add', 'friend action', ['add-friend', 'friends-only-add'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.sent', 'friend action', ['request-sent'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.accept', 'friend action', ['accept-request'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.friends', 'friend action', ['friends-mark'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.none', 'friend action', ['self', 'friends-only'], ['player-friends']),
  at(`${U}own-profile.ts`, 'control:button#me-invite', 'invite friends button', ['public', 'private', 'guest', 'purist'], ['own-profile']),
  at(`${U}own-profile.ts`, 'control:button#me-visibility', 'visibility button', ['private'], ['own-profile']),
];
