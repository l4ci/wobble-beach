import type { PublicProfile } from '@wobble/shared/protocol';

/**
 * One read of a public profile (#2325). `not-found`: the server answered 404 (unknown, malformed or hidden id, which it does not
 * tell apart); `offline`: no answer to show (no account server, network, rate limit, server error or an invalid reply).
 */
export type PublicProfileRead = { state: 'public'; profile: PublicProfile } | { state: 'not-found' } | { state: 'offline' };

/** The public profile read the player screen uses; it needs no account. Absent without the account service. */
export interface PublicProfilesUi {
  read(publicId: string): Promise<PublicProfileRead>;
}
