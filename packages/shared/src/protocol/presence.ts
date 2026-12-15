import { bool, exact, int, lit, obj, str, tagged, variant, type Check } from './check';
import { isPublicId } from './profile';

/**
 * Presence (#2327): what a friend sees of a signed-in account. `offline` also stands for an account that hides its status;
 * `match` covers every mode (online, bot, career, tournament).
 */
export type PresenceState = 'offline' | 'online' | 'match';
export const isPresenceState: Check<PresenceState> = lit('offline', 'online', 'match');

/** The server pings every presence socket this often; a socket that missed one ping is dropped. */
export const PRESENCE_PING_MS = 10_000;
/** Most presence sockets (tabs) one account may hold open; one more closes with `too-many`. */
export const PRESENCE_CONNECTIONS_MAX = 5;
/** The largest presence message either side accepts, in bytes. */
export const PRESENCE_MAX_BYTES = 256;

/**
 * What a client sends on the presence socket. `hello` comes first and redeems a single-use pass (`presencePass`); `state`
 * reports a match of any mode starting (`match`) or ending (`online`).
 */
export type PresenceClientMsg =
  | { t: 'hello'; pass: string }
  | { t: 'state'; state: Exclude<PresenceState, 'offline'> };
const PRESENCE_CLIENT_MSG: Check<PresenceClientMsg> = tagged<PresenceClientMsg, 't'>('t', {
  hello: variant({ pass: str(1, 64) }),
  state: variant({ state: lit('online', 'match') }),
});

/** Friends events (AC-6): `request` a friend request came in; `friends-changed` a request was answered or a friendship ended. */
export type PresenceEvent = 'request' | 'friends-changed';

/**
 * What the server sends: a friend's state, named by the friend's public id only (no account id or e-mail reaches another
 * client), or a friends event after which the client reads its friends list again.
 */
export type PresenceServerMsg =
  | { t: 'friend-state'; publicId: string; state: PresenceState }
  | { t: 'request' }
  | { t: 'friends-changed' };
const PRESENCE_SERVER_MSG: Check<PresenceServerMsg> = tagged<PresenceServerMsg, 't'>('t', {
  'friend-state': variant({ publicId: isPublicId, state: isPresenceState }),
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
