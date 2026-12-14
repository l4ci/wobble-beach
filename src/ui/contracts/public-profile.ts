import type { FriendRelation, PublicProfile } from '@wobble/shared/protocol';

/**
 * One read of a public profile (#2325). `not-found`: the server answered 404 (unknown, malformed or hidden id, which it does not
 * tell apart); `offline`: no answer to show (no account server, network, rate limit, server error or an invalid reply).
 * `friends-only` (#2326): a Friends profile read by someone who is not a friend: the name, whether a request can go out now and,
 * with a session, how the reader stands to it. A signed-in read of a public profile carries `relation` and `canRequest`.
 */
export type PublicProfileRead =
  | { state: 'public'; profile: PublicProfile }
  | { state: 'friends-only'; name: string; canRequest: boolean; relation?: FriendRelation }
  | { state: 'not-found' }
  | { state: 'offline' };

/** The public profile read the player screen uses; it sends the session when there is one. Absent without the account service. */
export interface PublicProfilesUi {
  read(publicId: string): Promise<PublicProfileRead>;
}
