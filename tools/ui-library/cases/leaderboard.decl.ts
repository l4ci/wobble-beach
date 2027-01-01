import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 14;
export const caseDecls = [
  kase('leaderboard', 'off', 'guest', 'loading', 'error', 'empty', 'ready', 'outside', 'provisional', 'no-entry', 'unrated', 'searching', 'inactive', 'few', 'top', 'tie', 'tie-list', 'long-name', 'reloading', 'reload-error', 'place-40', 'scopes', 'scope-country', 'scope-fallback', 'scopes-long'),
  kase('leaderboard-hidden', 'hidden'),
  kase('leaderboard-podium', 'outfits', 'you', 'tie', 'no-look', 'two', 'unknown-items', 'turbo', 'country', 'tall-wide', 'no-looks'),
  kase('leaderboard-rows', 'row-looks', 'row-plain', 'row-mixed'),
  kase('leaderboard-modes', 'classic', 'turbo', 'turbo-loading', 'turbo-empty', 'turbo-inactive'),
  kase('player', 'public', 'no-outfit', 'long-name', 'private', 'not-found', 'loading', 'offline'),
  kase('player-modes', 'turbo-off', 'classic-only', 'both', 'both-provisional', 'both-inactive', 'turbo-only', 'long'),
  kase('own-profile-modes', 'turbo-off', 'classic-only', 'turbo-only', 'both', 'classic-inactive'),
  kase('own-profile', 'public', 'inactive', 'guest', 'long-name', 'purist'),
  kase('player-own', 'own-public', 'own-friends', 'own-private'),
  kase('player-friends', 'add-friend', 'request-sent', 'accept-request', 'friends-mark', 'friend-unplayed', 'friends-only', 'friends-only-add', 'self'),
];
export const decl = caseDeclaration(caseDecls);

const LB = `${U}leaderboard.ts`;
const XL = 'src/ui/contracts/leaderboard.ts';
const PLAYER_STATES = ['public', 'private', 'not-found', 'loading', 'offline'];
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${U}leaderboard.ts`, 'ui-module', 'screen module', ['ready'], ['leaderboard']),
  at(`${U}leaderboard.ts`, 'ui-module', 'the small wobbles of the rows (#3258)', ['row-looks', 'row-plain', 'row-mixed'], ['leaderboard-rows']),
  // Leaderboard (#1334): every LeaderboardView status has a same-named state of the leaderboard case.
  at('src/ui/screens/defs.ts', 'screen:m-leaderboard', 'leaderboard screen', ['off', 'guest', 'loading', 'error', 'empty', 'ready', 'outside', 'no-entry', 'provisional', 'unrated', 'inactive', 'few', 'top', 'tie', 'tie-list', 'long-name', 'scopes', 'scope-country', 'scope-fallback', 'hidden'], ['leaderboard', 'leaderboard-hidden']),
  // The shared empty state (#2614) with the trophy: no account server, and an empty board.
  // One button builder: Retry, and the one button of the bar (#2882): Sign in for a guest (#2322), Play Ranked without a rank, Change for a private profile.
  at(LB, 'control:button.btn', 'message and bar button', ['error', 'off', 'guest', 'unrated', 'inactive', 'hidden'], ['leaderboard', 'leaderboard-hidden']),
  // Regional boards (#1699): the selected scope, with the fallback to Global when the selected board is gone.
  at(XL, 'state:LeaderboardScope.global', 'leaderboard scope', ['scopes', 'scope-fallback', 'scopes-long'], ['leaderboard']),
  at(XL, 'state:LeaderboardScope.continent', 'leaderboard scope', ['scopes'], ['leaderboard']),
  at(XL, 'state:LeaderboardScope.country', 'leaderboard scope', ['scope-country'], ['leaderboard']),
  ...same(XL, 'LeaderboardView.status', ['off', 'loading', 'ready', 'error'], 'leaderboard status', 'leaderboard'),
  // Public player profile (#2325): the screen opened from a leaderboard name, and the card in every state it can show.
  at(`${U}player.ts`, 'ui-module', 'screen module', ['public'], ['player']),
  at('src/ui/screens/defs.ts', 'screen:m-player', 'player screen', PLAYER_STATES, ['player']),
  at(`${C}profile-card.ts`, 'ui-module', 'profile card', PLAYER_STATES, ['player']),
  at(`${C}profile-hero.ts`, 'ui-module', 'picture of a profile', PLAYER_STATES, ['player']),
  at(`${C}profile-card.ts`, 'control:button.pcard-retry', 'retry button', ['offline'], ['player']),
  // The own profile card (#2325 T4), opened by the home profile pill: signed in, inactive, guest, Purist.
  at(`${U}own-profile.ts`, 'ui-module', 'screen module', ['public', 'guest'], ['own-profile']),
  at('src/ui/screens/defs.ts', 'screen:m-me', 'own profile screen', ['public', 'inactive', 'guest', 'long-name', 'purist'], ['own-profile']),
  at(`${U}own-profile.ts`, 'control:button#me-edit', 'Edit', ['public', 'guest'], ['own-profile']),
  at(`${U}own-profile.ts`, 'control:button#me-public', 'Public profile', ['public', 'guest'], ['own-profile']),
  at(`${U}own-profile.ts`, 'control:button#me-share', 'share link of My profile', ['public'], ['own-profile']),
  at(`${C}profile-rank.ts`, 'ui-module', 'rank in words', ['public', 'inactive'], ['own-profile']),
  // The own public page (#2888): its link, and who sees it.
  at(`${U}player.ts`, 'control:button#pl-share', 'share link button', ['own-public', 'own-friends', 'own-private'], ['player-own']),
  at(`${U}player.ts`, 'control:button#pl-change', 'visibility button', ['own-friends', 'own-private'], ['player-own']),
  // Friend actions on a player's page (#2326): by relation, and the private card of a Friends profile.
  at(`${C}friend-action.ts`, 'ui-module', 'friend action', ['add-friend', 'request-sent', 'accept-request', 'friends-mark'], ['player-friends']),
  at(`${C}friend-action.ts`, 'control:button.btn', 'friend action button', ['add-friend', 'request-sent', 'accept-request'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.add', 'friend action', ['add-friend', 'friends-only-add'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.sent', 'friend action', ['request-sent'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.accept', 'friend action', ['accept-request'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.friends', 'friend action', ['friends-mark'], ['player-friends']),
  at(`${C}friend-action.ts`, 'state:FriendActionState.none', 'friend action', ['self', 'friends-only'], ['player-friends']),
];
