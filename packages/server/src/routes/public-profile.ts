import type { FastifyInstance } from 'fastify';
import { ROUTES } from '@wobble/shared';
import type { DepsOf } from '../app';
import { clientKey } from '../client-ip';
import { publicProfileReader, type RankSource } from '../public-profile';
import { LEADERBOARD_GUEST_PER_MINUTE } from './leaderboard';

/** Profile reads per client address and minute (#2325): the leaderboard's guest budget, in a budget of its own. */
export const PUBLIC_PROFILE_PER_MINUTE = LEADERBOARD_GUEST_PER_MINUTE;

const NOT_FOUND = { error: 'not-found' } as const;

/**
 * A public profile by its public id (#2325 T1), with or without an account: the reply is the same for every caller, so the route
 * reads no credential. Every caller spends `PUBLIC_PROFILE_PER_MINUTE` reads a minute per address (429 with `Retry-After`
 * beyond). An unknown, malformed or hidden id and a pending deletion answer the same 404 with the same body and headers, through
 * the same cached read. `no-store`, like the board: the server keeps the 30 s cache, so a hidden or deleted profile leaves every
 * client within it.
 */
export function publicProfileRoutes(app: FastifyInstance, deps: DepsOf<never, 'publicProfiles'>, board: RankSource): void {
  const profiles = publicProfileReader(deps.store.publicProfiles, board);
  const budget = app.createRateLimit({ max: PUBLIC_PROFILE_PER_MINUTE, timeWindow: '1 minute', keyGenerator: req => `profile:${clientKey(req.ip)}` });
  app.get<{ Params: { publicId: string } }>(ROUTES.publicProfile.path, { config: { rateLimit: false, surface: 'board' as const } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const spent = await budget(req);
    if (!spent.isAllowed && spent.isExceeded) return reply.code(429).header('Retry-After', spent.ttlInSeconds).send({ error: 'rate-limited' });
    const profile = await profiles.read(app.now(), req.params.publicId);
    return profile ?? reply.code(404).send(NOT_FOUND);
  });
}
