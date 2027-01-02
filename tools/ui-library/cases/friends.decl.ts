import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 33;
const SCREEN_STATES = ['friends-list', 'friends-footer', 'footer-qr', 'challenge-message', 'challenge-connecting', 'presence-groups', 'friends-empty', 'friends-empty-invite', 'invite-qr', 'invite-phone', 'invite-desktop', 'invite-pad-focus', 'requests', 'requests-empty', 'requests-full', 'loading', 'offline', 'remove-confirm', 'signed-out', 'session-loading', 'session-failed', 'challenge-online', 'challenge-offline', 'challenge-match', 'challenge-self-busy', 'challenge-hidden', 'challenge-own-match', 'challenge-own-hidden', 'watch-match', 'friends-long', 'menu-open'];
const SEARCH_STATES = ['search-short', 'search-loading', 'search-results', 'search-phone', 'search-none', 'search-limited', 'search-offline'] as const;
const CHALLENGE_STATES = ['incoming-crossed-guarded', 'incoming-guarded', 'rules-standard', 'rules-custom', 'incoming-custom', 'waiting-custom', 'cancelled-custom', 'idle', 'sending', 'waiting', 'incoming-standard', 'incoming-expiring', 'accepted', 'declined', 'no-answer', 'friend-offline', 'friend-busy', 'cancelled', 'rate-limited', 'unavailable', 'rules-team', 'incoming-team', 'team-unavailable'];
export const caseDecls = [
  kase('friends', ...SCREEN_STATES, ...SEARCH_STATES),
  kase('friend-challenge', ...CHALLENGE_STATES),
  kase('player-row', 'leaderboard', 'leaderboard-you', 'friend', 'friend-no-look', 'friend-unplayed', 'friend-online', 'friend-match', 'friend-offline', 'request', 'invited'),
];
export const decl = caseDeclaration(caseDecls);

const F = `${U}friends.ts`;
const XF = 'src/ui/contracts/friends.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}friend-challenge.ts`, 'ui-module', 'friend challenge dialog', CHALLENGE_STATES, ['friend-challenge']),
  at(`${C}friend-challenge.ts`, 'control:button#fc-send', 'send chosen rules', ['rules-standard', 'rules-custom'], ['friend-challenge']),
  at(`${C}friend-challenge.ts`, 'control:button#fc-accept', 'accept challenge', ['incoming-standard', 'incoming-expiring', 'incoming-guarded', 'incoming-crossed-guarded'], ['friend-challenge']),
  at(`${C}friend-challenge.ts`, 'control:button#fc-decline', 'decline challenge', ['incoming-standard', 'incoming-guarded', 'incoming-crossed-guarded'], ['friend-challenge']),
  at(`${C}friend-challenge.ts`, 'control:button#fc-cancel', 'cancel challenge', ['waiting', 'waiting-custom', 'rules-standard', 'rules-custom'], ['friend-challenge']),
  at(`${C}friend-challenge.ts`, 'control:button#fc-dismiss', 'dismiss outcome', ['accepted', 'declined', 'no-answer', 'friend-offline', 'friend-busy', 'cancelled', 'rate-limited', 'unavailable'], ['friend-challenge']),
  ...(['idle', 'choosing', 'sending', 'waiting', 'incoming', 'accepted', 'declined', 'no-answer', 'offline', 'busy', 'cancelled', 'rate-limited', 'unavailable'] as const).map(state => {
    const states = state === 'cancelled' ? ['cancelled', 'cancelled-custom'] : state === 'choosing' ? ['rules-standard', 'rules-custom'] : state === 'incoming' ? ['incoming-standard', 'incoming-expiring', 'incoming-guarded', 'incoming-crossed-guarded'] : state === 'offline' ? ['friend-offline'] : state === 'busy' ? ['friend-busy'] : [state];
    return at('src/ui/contracts/challenges.ts', `state:ChallengeView.state.${state}`, 'challenge lifecycle', states, ['friend-challenge']);
  }),
  ...([['hidden', 'challenge-own-hidden'], ['match', 'challenge-own-match'], ['busy', 'challenge-self-busy'], ['connecting', 'challenge-connecting']] as const)
    .map(([block, state]) => at('src/ui/contracts/challenges.ts', `state:ChallengeBlock.${block}`, 'why no invitation can go out (#3254)', [state], ['friends'])),
  ...(['choosing', 'sending', 'waiting', 'incoming', 'accepted', 'declined', 'no-answer', 'offline', 'busy', 'cancelled', 'rate-limited', 'unavailable'] as const).map(state => {
    const states = state === 'cancelled' ? ['cancelled', 'cancelled-custom'] : state === 'choosing' ? ['rules-standard', 'rules-custom'] : state === 'incoming' ? ['incoming-standard', 'incoming-guarded', 'incoming-crossed-guarded'] : state === 'offline' ? ['friend-offline'] : state === 'busy' ? ['friend-busy'] : [state];
    return at(`${C}friend-challenge.ts`, `registry:CHALLENGE_MESSAGE.${state}`, 'challenge message', states, ['friend-challenge']);
  }),
  at(`${C}friend-row.ts`, 'ui-module', 'friends row', ['friends-list'], ['friends']),
  ...(['online', 'match', 'offline'] as const).map(st => at(`${C}friend-row.ts`, `registry:PRESENCE_ORDER.${st}`, 'friend order', ['presence-groups'], ['friends'])),
  // The friends list (#2326): tabs Friends and Requests over the shared player rows.
  at(F, 'ui-module', 'screen module', ['friends-list'], ['friends']),
  at('src/ui/screens/defs.ts', 'screen:m-friends', 'friends screen', SCREEN_STATES, ['friends']),
  at(`${C}player-search.ts`, 'ui-module', 'player search (#3067)', SEARCH_STATES, ['friends']),
  ...([['idle', 'friends-list'], ['short', 'search-short'], ['loading', 'search-loading'], ['ready', 'search-results'], ['limited', 'search-limited'], ['offline', 'search-offline']] as const).map(([st, state]) => at(`${C}player-search.ts`, `state:PlayerSearchView.status.${st}`, 'player search', [state], ['friends'])),
  at(`${C}search-field.ts`, 'ui-module', 'search field component', ['friends-list', ...SEARCH_STATES], ['friends']),
  at(`${C}search-field.ts`, 'control:input', 'player search field', ['friends-list', ...SEARCH_STATES], ['friends']),
  at(`${C}search-field.ts`, 'control:button.search-field-clear', 'empties the search field', SEARCH_STATES, ['friends']),
  at(F, 'control:button#fr-search-retry', 'searches again', ['search-offline'], ['friends']),
  at(F, 'control:button#fr-retry', 'retry button', ['offline'], ['friends']),
  at(F, 'control:button#fr-signin', 'sign-in button of the pitch', ['signed-out'], ['friends']),
  at(F, 'control:button#fr- -', 'main action of a friend, icon and text (#2987)', ['friends-list', 'watch-match', 'menu-open', 'challenge-online', 'challenge-offline', 'challenge-match', 'challenge-self-busy', 'challenge-hidden', 'challenge-own-match', 'challenge-own-hidden'], ['friends']),
  at(F, 'control:button#fr-menu-', 'dots of a friend (#2987)', ['friends-list', 'watch-match', 'menu-open', 'challenge-online', 'challenge-offline', 'challenge-match', 'challenge-self-busy', 'challenge-hidden', 'challenge-own-match', 'challenge-own-hidden'], ['friends']),
  at(F, 'state:FriendsTab.friends', 'friends tab', ['friends-list', 'friends-empty', 'friends-empty-invite'], ['friends']),
  at(F, 'state:FriendsTab.invite', 'friends tab', ['invite-phone', 'invite-desktop', 'invite-qr', 'invite-pad-focus'], ['friends']),
  at(F, 'control:button#fr-foot-invite', 'footer button to the Invite tab (#3254)', ['friends-footer'], ['friends']),
  at(F, 'control:button#fr-foot-qr-open', 'footer side action: the QR code of the invite link (#3254)', ['friends-footer', 'footer-qr'], ['friends']),
  at(F, 'control:button#fr-find-open', 'leads to the player search from an empty list (#3253)', ['friends-empty', 'requests-empty'], ['friends']),
  at(F, 'control:button#fr-invite-open', 'opens the Invite tab from the empty list (#3180)', ['friends-empty-invite'], ['friends']),
  at(`${C}qr-popup.ts`, 'ui-module', 'QR code behind a button (#3180)', ['invite-qr'], ['friends']),
  at(F, 'state:FriendsTab.requests', 'friends tab', ['requests', 'requests-empty', 'requests-full'], ['friends']),
  at(XF, 'state:FriendsView.status.off', 'friends status', ['signed-out'], ['friends']),
  at(XF, 'state:FriendsView.status.loading', 'friends status', ['loading'], ['friends']),
  at(XF, 'state:FriendsView.status.ready', 'friends status', ['friends-list'], ['friends']),
  at(XF, 'state:FriendsView.status.error', 'friends status', ['offline'], ['friends']),
  // Presence (#2327): the friends grouped Online, In a match, Offline, each row with its status dot.
  ...(['online', 'match', 'offline'] as const).map(st => at(`${C}friend-row.ts`, `registry:PRESENCE_LABEL.${st}`, 'friend status', ['presence-groups'], ['friends'])),
  ...(['online', 'match', 'offline'] as const).map(st => at(`${C}friend-row.ts`, `registry:PRESENCE_LABEL.${st}`, 'friend status dot', [`friend-${st}`], ['player-row'])),
  // The row both lists share (#2326): the leaderboard's rank and rating, the friend's wobble, level and action.
  at(`${C}player-row.ts`, 'ui-module', 'player row', ['leaderboard', 'friend'], ['player-row']),
  at(`${C}player-row.ts`, 'control:a.lb-name', 'player profile link', ['leaderboard', 'friend'], ['player-row']),
  at(`${C}player-row.ts`, 'control:button.btn', 'round icon button of a row (#3253)', ['friends-list', 'requests', 'search-results'], ['friends']),
  ...['accept', 'remove', 'add', 'sent'].map(id => at(`${C}player-row.ts`, `registry:ROW_ICONS.${id}`, 'row button icon', ['requests', 'search-results'], ['friends'])),
];
