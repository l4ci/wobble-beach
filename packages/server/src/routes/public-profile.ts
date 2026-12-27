import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, type FriendsOnlyProfile, type PublicProfile } from '@wobble/shared';
import type { DepsOf } from '../app';
import { clientKey } from '../client-ip';
import { authenticate, bearer, cookieSecret } from '../http/auth';
import { publicProfileReader, seenByStranger, type RankSource } from '../public-profile';
import { LEADERBOARD_GUEST_PER_MINUTE } from './leaderboard';

/** Profile reads per client address and minute (#2325): the leaderboard's guest budget, in a budget of its own. */
export const PUBLIC_PROFILE_PER_MINUTE = LEADERBOARD_GUEST_PER_MINUTE;

const NOT_FOUND = { error: 'not-found' } as const;

/**
 * A public profile by its public id (#2325 T1), with or without an account. Every caller spends `PUBLIC_PROFILE_PER_MINUTE` reads
 * a minute per address (429 with `Retry-After` beyond). An unknown, malformed or private id and a pending deletion answer the same
 * 404 with the same body and headers, through the same cached read. `no-store`, like the board: the server keeps the 30 s cache,
 * so a hidden or deleted profile leaves every client within it, and a reply that depends on the session is never kept by a cache.
 *
 * With a session (#2326; a request with neither a bearer nor a session cookie is a guest, as on the board, and one with either
 * is authenticated with its 401): the reply carries `relation` and `canRequest`, and for a friend the score (#2329). A Friends profile answers its owner and its
 * friends in full, everyone else 403 `FriendsOnlyProfile` (the name only; `relation` only with a session).
 */
export function publicProfileRoutes(app: FastifyInstance, deps: DepsOf<'hashSecret' | 'rankedTurbo', 'publicProfiles' | 'accounts' | 'friends'>, board: RankSource, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const profiles = publicProfileReader(deps.store.publicProfiles, board, undefined, undefined, deps.rankedTurbo === true);
  const budget = app.createRateLimit({ max: PUBLIC_PROFILE_PER_MINUTE, timeWindow: '1 minute', keyGenerator: req => `profile:${clientKey(req.ip)}` });
  app.get<{ Params: { publicId: string } }>(ROUTES.publicProfile.path, { config: { rateLimit: false, surface: 'board' as const } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const spent = await budget(req);
    if (!spent.isAllowed && spent.isExceeded) return reply.code(429).header('Retry-After', spent.ttlInSeconds).send({ error: 'rate-limited' });
    const viewer = bearer(req) === null && cookieSecret(req) === undefined ? null : (await authenticate(app, req, deps, deviceOf)).proof.accountId;
    const read = await profiles.read(app.now(), req.params.publicId);
    if (!read) return reply.code(404).send(NOT_FOUND);
    const stand = viewer === null ? null : await deps.store.friends.relation(viewer, read.accountId, app.now());
    if (!seenByStranger(read.visibility) && stand?.relation !== 'self' && stand?.relation !== 'friend') {
      return reply.code(403).send({ error: 'friends-only', name: read.profile.name, canRequest: stand?.canRequest ?? false, ...(stand ? { relation: stand.relation } : {}) } satisfies FriendsOnlyProfile);
    }
    // The score only for a friend (#2329): `relation` carries it for no other relation.
    return stand ? { ...read.profile, relation: stand.relation, canRequest: stand.canRequest, ...(stand.score ? { score: stand.score } : {}) } satisfies PublicProfile : read.profile;
  });
}
