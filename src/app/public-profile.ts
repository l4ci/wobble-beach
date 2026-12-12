import { ROUTES } from '@wobble/shared/protocol';
import type { AccountRequests } from './account-request';
import type { PublicProfileRead } from '../ui/contracts/public-profile';

/**
 * `GET /profiles/:publicId` (#2325): a player's public profile, read without an account (`auth: 'public'`). A 404 is
 * `not-found` (the server does not tell an unknown, malformed or hidden id apart); no API, a network failure, 429, 5xx or an
 * invalid reply is `offline`. Never throws.
 */
export async function readPublicProfile(api: Pick<AccountRequests, 'send'> | null, publicId: string): Promise<PublicProfileRead> {
  if (!api) return { state: 'offline' };
  try {
    const route = ROUTES.publicProfile;
    const res = await api.send(route, { params: { publicId }, auth: 'public' });
    if (res.kind === 'ok' && route.res(res.body)) return { state: 'public', profile: res.body };
    return res.kind === 'failed' && res.status === 404 ? { state: 'not-found' } : { state: 'offline' };
  } catch {
    return { state: 'offline' };
  }
}
