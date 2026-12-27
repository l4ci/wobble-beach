import { bool, exact, int, lit, nullable, obj, opt, pattern, str, tagged, variant, wireId, type Check } from './check';
import { isChallengeRulesCode } from '../challenge-rules';
import { isPublicId } from './profile';

/**
 * Presence (#2327): what a friend sees of a signed-in account. `offline` also stands for an account that hides its status;
 * `match` covers every mode (online, bot, career, tournament).
 */
export type PresenceState = 'offline' | 'online' | 'match';
export const isPresenceState: Check<PresenceState> = lit('offline', 'online', 'match');

/** A running match by its id for `open` on the watch socket (#2895), and the simulation version that plays it. */
export interface FriendMatch { id: string; sim: number }

/** Authenticated account's aggregate before its visibility switch; only its own sockets receive it. */
export interface OwnPresence { state: PresenceState; showStatus: boolean }

/** The server pings every presence socket this often; a socket that missed one ping is dropped. */
export const PRESENCE_PING_MS = 10_000;
/** Most presence sockets (tabs) one account may hold open; one more closes with `too-many`. */
export const PRESENCE_CONNECTIONS_MAX = 5;
/** The largest presence message either side accepts, in bytes. */
export const PRESENCE_MAX_BYTES = 256;

export const CHALLENGE_TIMEOUT_MS = 20_000;
export const CHALLENGE_SENDS_PER_MINUTE = 5;
export const CHALLENGE_RESERVATION_MS = 60_000;

/** Unranked challenges use the authenticated presence channel. */
export type ChallengeClientMsg =
  | { t: 'challenge-send'; publicId: string; rules?: string }
  | { t: 'challenge-answer'; id: string; accept: boolean }
  | { t: 'challenge-cancel'; id: string };
export type ChallengeServerMsg =
  | { t: 'challenge-pending'; id: string; publicId: string; expiresAt: number; serverTime: number }
  | { t: 'challenge-offer'; id: string; publicId: string; expiresAt: number; serverTime: number; rules?: string }
  | { t: 'challenge-accepted'; id: string; code: string; role: 'host' | 'guest'; seat: string }
  | { t: 'challenge-ended'; id: string; reason: 'declined' | 'no-answer' | 'offline' | 'busy' | 'cancelled' | 'unavailable' }
  | { t: 'challenge-error'; reason: 'unavailable' | 'pending' | 'rate-limited' | 'busy' };

/**
 * What a client sends on the presence socket. `hello` comes first and redeems a single-use pass (`presencePass`); `state`
 * reports a match of any mode starting (`match`) or ending (`online`).
 */
export type PresenceClientMsg = ChallengeClientMsg
  | { t: 'hello'; pass: string }
  | { t: 'state'; state: Exclude<PresenceState, 'offline'> }
  /** This account plays on the seat that got `key` with `watch` on the signaling socket (#2895), so its status switch decides whether the match is listed. */
  | { t: 'watch-seat'; key: string };
const PRESENCE_CLIENT_MSG: Check<PresenceClientMsg> = tagged<PresenceClientMsg, 't'>('t', {
  'challenge-send': exact({ t: lit('challenge-send'), publicId: isPublicId, rules: opt(isChallengeRulesCode) }),
  'challenge-answer': exact({ t: lit('challenge-answer'), id: wireId, accept: bool }),
  'challenge-cancel': exact({ t: lit('challenge-cancel'), id: wireId }),
  hello: variant({ pass: str(1, 64) }),
  state: variant({ state: lit('online', 'match') }),
  'watch-seat': variant({ key: str(1, 64) }),
});

/** Friends events (AC-6): `request` a friend request came in; `friends-changed` a request was answered or a friendship ended. */
export type PresenceEvent = 'request' | 'friends-changed';

/**
 * What the server sends: a friend's state, named by the friend's public id only (no account id or e-mail reaches another
 * client), or a friends event after which the client reads its friends list again.
 */
export type PresenceServerMsg = ChallengeServerMsg
  | ({ t: 'self-state' } & OwnPresence)
  | { t: 'friend-state'; publicId: string; state: PresenceState }
  /** The match of a friend that this account may watch (#2895), or null once there is none. Sent when it changes, never for a point. An offline friend has none. */
  | { t: 'friend-match'; publicId: string; match: FriendMatch | null }
  /** What names this account to the watch routes, as long as this socket is open. Absent on a server without live watching. */
  | { t: 'watch-pass'; pass: string }
  | { t: 'request' }
  | { t: 'friends-changed' };
const PRESENCE_SERVER_MSG: Check<PresenceServerMsg> = tagged<PresenceServerMsg, 't'>('t', {
  'challenge-pending': variant({ id: wireId, publicId: isPublicId, expiresAt: int(0), serverTime: int(0) }),
  'challenge-offer': variant({ id: wireId, publicId: isPublicId, expiresAt: int(0), serverTime: int(0), rules: opt(isChallengeRulesCode) }),
  'challenge-accepted': variant({ id: wireId, code: pattern(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/), role: lit('host', 'guest'), seat: wireId }),
  'challenge-ended': variant({ id: wireId, reason: lit('declined', 'no-answer', 'offline', 'busy', 'cancelled', 'unavailable') }),
  'challenge-error': variant({ reason: lit('unavailable', 'pending', 'rate-limited', 'busy') }),
  'self-state': variant({ state: isPresenceState, showStatus: bool }),
  'friend-state': variant({ publicId: isPublicId, state: isPresenceState }),
  'friend-match': variant({ publicId: isPublicId, match: nullable(obj<FriendMatch>({ id: str(1, 64), sim: int(0, 999_999) })) }),
  'watch-pass': variant({ pass: str(1, 64) }),
  request: variant({}),
  'friends-changed': variant({}),
});

const parse = <T>(check: Check<T>) => (raw: string): T | null => {
  if (raw.length > PRESENCE_MAX_BYTES) return null;
  try { const v: unknown = JSON.parse(raw); return check(v) ? v : null; } catch { return null; }
};
export const parsePresenceClientMsg = parse(PRESENCE_CLIENT_MSG);
export const parsePresenceServerMsg = parse(PRESENCE_SERVER_MSG);

/** `POST /account/presence/pass`: a single-use pass for the presence socket. */
export interface PresencePass { pass: string; expiresAt: number }
export const isPresencePass: Check<PresencePass> = obj<PresencePass>({ pass: str(1, 64), expiresAt: int(0) });

/** Body of `PUT /account/presence/settings`: the 'Show my status to friends' switch. */
export interface PresenceSettingsWrite { showStatus: boolean }
export const isPresenceSettingsWrite: Check<PresenceSettingsWrite> = exact<PresenceSettingsWrite>({ showStatus: bool });
