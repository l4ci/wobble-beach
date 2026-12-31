import { BOARD_NAME_MAX, isBoardCountry, isProfileLook, type ProfileLook } from './board';
import { bool, exact, int, lit, list, nullable, obj, opt, str, type Check } from './check';
import { isFriendRelation, isHeadToHead, isPublicId, type FriendRelation, type HeadToHead } from './profile';

/**
 * Friends (#2326): two account players become friends by request and consent. Players are named by their public id (#2325),
 * never by account id. A friendship has no direction once accepted.
 */
/** Most friends an account can have. */
export const FRIENDS_MAX = 100;
/** Most open outgoing requests an account can have. */
export const FRIEND_REQUESTS_OUT_MAX = 20;
/** After a decline the same sender cannot ask the same receiver again for this many days. */
export const FRIEND_DECLINE_COOLDOWN_DAYS = 30;
export const FRIEND_DECLINE_COOLDOWN_MS = FRIEND_DECLINE_COOLDOWN_DAYS * 86_400_000;
/** Most open incoming requests the friends list carries: the newest; older ones stay stored and show once newer ones are answered. */
export const FRIEND_REQUESTS_IN_LIST_MAX = 100;

/** One player in the friends list or a request row: what the public profile shows in one line, read the same way. */
export interface FriendPlayer {
  publicId: string;
  name: string;
  /** A board country (`XX` = no flag). */
  country: string;
  level: number;
  look: ProfileLook | null;
}
const FRIEND_PLAYER = { publicId: isPublicId, name: str(1, BOARD_NAME_MAX), country: isBoardCountry, level: int(1), look: nullable(isProfileLook) };
export const isFriendPlayer: Check<FriendPlayer> = obj<FriendPlayer>(FRIEND_PLAYER);

/**
 * A friend in the friends list: the player and the score against them (`0 : 0` for a pair that never played). This server always
 * sends `score`; it is optional on the wire so a client keeps reading a server from before #2329 (a rollback, or web and API
 * deployed apart), and shows no score then, never `0 : 0`.
 */
export interface FriendRow extends FriendPlayer {
  score?: HeadToHead;
  /** An invite can reach this friend while they are offline (#3210); quiet hours do not count. Absent: the server sends no messages. */
  offlineInvite?: boolean;
}
export const isFriendRow: Check<FriendRow> = obj<FriendRow>({ ...FRIEND_PLAYER, score: opt(isHeadToHead), offlineInvite: opt(bool) });

/** An open request; `at` is when it was sent (epoch ms). */
export interface FriendRequestRow { player: FriendPlayer; at: number }
export const isFriendRequestRow: Check<FriendRequestRow> = obj<FriendRequestRow>({ player: isFriendPlayer, at: int(0) });

/**
 * `GET /account/friends`: the signed-in account's friends (by name), open incoming (the newest `FRIEND_REQUESTS_IN_LIST_MAX`) and outgoing requests (newest first) and
 * its own 'Allow friend requests' switch. A player without a published board entry is left out of every list.
 */
export interface FriendsReply {
  friends: FriendRow[];
  incoming: FriendRequestRow[];
  outgoing: FriendRequestRow[];
  allowRequests: boolean;
  /**
   * 'Show my status to friends' (#2327). This server always sends it; optional so a client keeps reading a server from before
   * #2327, and reads the switch as on then.
   */
  showStatus?: boolean;
}
export const isFriendsReply: Check<FriendsReply> = obj<FriendsReply>({
  friends: list(isFriendRow, FRIENDS_MAX), incoming: list(isFriendRequestRow, FRIEND_REQUESTS_IN_LIST_MAX), outgoing: list(isFriendRequestRow, FRIEND_REQUESTS_OUT_MAX),
  allowRequests: bool, showStatus: opt(bool),
});

/** Body of `POST /account/friends/requests`. */
export interface FriendRequestWrite { publicId: string }
export const isFriendRequestWrite: Check<FriendRequestWrite> = exact<FriendRequestWrite>({ publicId: isPublicId });

/**
 * What `POST /account/friends/requests` did: `sent`, or `accepted` when the receiver had already asked the sender (the two
 * requests meet and the pair becomes friends at once).
 */
export interface FriendRequestReply { result: 'sent' | 'accepted' }
export const isFriendRequestReply: Check<FriendRequestReply> = obj<FriendRequestReply>({ result: lit('sent', 'accepted') });

/**
 * Refusal codes of the friends routes, in a 4xx body `{ error }`:
 * - `not-found` (404): no such player, or the player takes no requests. The reply does not tell the two apart.
 * - `self` (400): a request to oneself.
 * - `already-friends` / `already-requested` (409): the pair is friends, or the sender's request is still open.
 * - `cooldown` (409): the receiver declined this sender less than 30 days ago.
 * - `friends-limit` (409): the sender has 100 friends. `their-friends-limit` (409): the receiver has.
 * - `requests-limit` (409): the sender has 20 open outgoing requests.
 * - `no-request` (404): accept, decline or withdraw found no open request; remove found no friendship.
 * - `no-entry` (409): the sender has no published board entry yet, so nobody could see who asks.
 */
export const FRIEND_ERRORS = ['not-found', 'self', 'already-friends', 'already-requested', 'cooldown', 'friends-limit', 'their-friends-limit', 'requests-limit', 'no-request', 'no-entry'] as const;
export type FriendError = typeof FRIEND_ERRORS[number];
export interface FriendRefusal { error: FriendError }
export const isFriendRefusal: Check<FriendRefusal> = obj<FriendRefusal>({ error: lit(...FRIEND_ERRORS) });

/** Fewest characters of a name search; a player number (`#1234`, `Name#1234`) has its own form. */
export const FRIEND_SEARCH_MIN = 2;
/** Longest search text: the longest name, `#` and the longest number, with room for accents typed as marks of their own. */
export const FRIEND_SEARCH_TEXT_MAX = 64;
/** Most players one search answers. */
export const FRIEND_SEARCH_RESULTS_MAX = 10;
/** Body of `POST /account/friends/search` (#3067): what the player typed, a name, `#1234` or `Name#1234`. In the body and not in the URL, so no log of URLs can hold it. */
export interface FriendSearchRequest { q: string }
export const isFriendSearchRequest: Check<FriendSearchRequest> = exact<FriendSearchRequest>({ q: str(1, FRIEND_SEARCH_TEXT_MAX) });
/** A found player and how the searcher stands to them. It never carries the player's number. */
export interface FriendSearchRow { player: FriendPlayer; relation: Exclude<FriendRelation, 'self'> }
/** The players a search found, best match first. Empty for every other text: the reply does not tell why. */
export interface FriendSearchReply { players: FriendSearchRow[] }
export const isFriendSearchReply: Check<FriendSearchReply> = obj<FriendSearchReply>({
  players: list(obj<FriendSearchRow>({ player: isFriendPlayer, relation: lit('none', 'friend', 'outgoing', 'incoming') }), FRIEND_SEARCH_RESULTS_MAX),
});

/** Body of `PUT /account/friends/settings`. */
export interface FriendSettingsWrite { allowRequests: boolean }
export const isFriendSettingsWrite: Check<FriendSettingsWrite> = exact<FriendSettingsWrite>({ allowRequests: bool });

/**
 * The 403 body of `GET /profiles/:publicId` for a Friends profile read by someone who is not a friend: the name only, and whether
 * the reader can send a request now (signed in, requests allowed, no open request or cooldown in the way).
 */
export interface FriendsOnlyProfile { error: 'friends-only'; name: string; canRequest: boolean; relation?: FriendRelation }
export const isFriendsOnlyProfile: Check<FriendsOnlyProfile> = obj<FriendsOnlyProfile>({
  error: lit('friends-only'), name: str(1, BOARD_NAME_MAX), canRequest: bool, relation: opt(isFriendRelation),
});
