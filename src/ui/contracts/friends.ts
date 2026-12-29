import type { FriendError, FriendSearchRow, FriendsReply, OwnPresence, PresenceState } from '@wobble/shared/protocol';

/**
 * The signed-in account's friends (#2326) as the screens show them. `off`: no account server or no session (nothing is read);
 * `loading`: a foreground read is in flight (the last reply stays shown); `error`: the last foreground read failed. `pending`
 * holds the public ids with an action in flight, so their buttons wait.
 */
export interface FriendsView {
  readonly status: 'off' | 'loading' | 'ready' | 'error';
  readonly reply: FriendsReply | null;
  readonly pending: readonly string[];
  /** Each friend's state by public id (#2327); a friend without an entry, or no map at all (no presence connection), is offline. */
  readonly presence?: Readonly<Record<string, PresenceState>>;
  /** The match of a friend that this player can watch, by the friend's public id (#2895). */
  readonly watch?: Readonly<Record<string, string>>;
  /** Authenticated account aggregate; absent until a supporting server supplies it. */
  readonly ownPresence?: Readonly<OwnPresence>;
}

/** What a friends action did: `sent` / `accepted` for a request, `done` for the rest; a refusal code, `offline` for no usable answer, or `stale` when the identity changed meanwhile (show nothing). */
export type FriendActionResult = { ok: true; result: 'sent' | 'accepted' | 'done' } | { ok: false; error: FriendError | 'offline' | 'stale' };

/** The answer of a player search (#3067): the players found, `limited` after too many searches, `offline` for no usable answer, or `stale` when the identity changed meanwhile. */
export type FriendSearchResult = { state: 'found'; players: FriendSearchRow[] } | { state: 'limited' | 'offline' | 'stale' };

export interface FriendsUi {
  view(): FriendsView;
  /** Reads the lists; `background` never shows `loading` and keeps the last reply on a failure. */
  refresh(opts?: { background?: boolean }): Promise<void>;
  /** A background read at most once per minute (the home menu calls it on each render); skipped while one is in flight. */
  poll(): void;
  /** Open incoming requests of the last reply; 0 while off or before the first reply. */
  incoming(): number;
  /** Players by a name, `#1234` or `Name#1234`. */
  search(q: string): Promise<FriendSearchResult>;
  send(publicId: string): Promise<FriendActionResult>;
  accept(publicId: string): Promise<FriendActionResult>;
  decline(publicId: string): Promise<FriendActionResult>;
  withdraw(publicId: string): Promise<FriendActionResult>;
  remove(publicId: string): Promise<FriendActionResult>;
  /** 'Allow friend requests'. */
  setAllowRequests(on: boolean): Promise<FriendActionResult>;
  /** Friends of the last reply that are online or in a match (#2327); 0 while off. */
  online(): number;
  /** 'Show my status to friends' (#2327). */
  setShowStatus(on: boolean): Promise<FriendActionResult>;
}
