import { ROUTES, isFriendsOnlyProfile } from '@wobble/shared/protocol';
import type { AccountReply, AccountRequests } from './account-request';
import type { PublicProfileRead } from '../ui/contracts/public-profile';

/**
 * `GET /profiles/:publicId` (#2325): a player's public profile. Signed in, the read carries the session (#2326), so the reply names
 * how the reader stands to the profile and a friend reads a Friends profile in full; a refused session (401) reads again without
 * one. A 404 is `not-found` (the server does not tell an unknown, malformed or private id apart); a 403 `friends-only` is the
 * Friends profile of someone the reader is not friends with; no API, a network failure, 429, 5xx or an invalid reply is
 * `offline`. Never throws.
 */
export async function readPublicProfile(api: Pick<AccountRequests, 'send'> & Partial<Pick<AccountRequests, 'usable'>> | null, publicId: string): Promise<PublicProfileRead> {
  if (!api) return { state: 'offline' };
  try {
    const route = ROUTES.publicProfile;
    const send = (auth?: 'public'): Promise<AccountReply> => api.send(route, { params: { publicId }, errorBody: true, ...(auth ? { auth } : {}) });
    const own = api.usable?.() ? await send() : null;
    const res = own === null || own.kind === 'unauthorized' ? await send('public') : own;
    if (res.kind === 'ok' && route.res(res.body)) return { state: 'public', profile: res.body };
    if (res.kind === 'failed' && res.status === 403 && isFriendsOnlyProfile(res.body)) {
      const { name, canRequest, relation } = res.body;
      return relation === undefined ? { state: 'friends-only', name, canRequest } : { state: 'friends-only', name, canRequest, relation };
    }
    return res.kind === 'failed' && res.status === 404 ? { state: 'not-found' } : { state: 'offline' };
  } catch {
    return { state: 'offline' };
  }
}
