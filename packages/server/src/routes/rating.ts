import type { FastifyInstance, FastifyRequest } from 'fastify';
import { RATING_PROVISIONAL_GAMES, ROUTES, type AccountRating, type RatingStanding } from '@wobble/shared';
import type { DepsOf } from '../app';
import { authenticate } from '../http/auth';
import type { Rating } from '../rating';

const standing = (r: Rating | null): RatingStanding => (r ? { rating: r.rating, games: r.games, provisional: r.games < RATING_PROVISIONAL_GAMES } : { rating: null });

/**
 * The signed-in account's own rating (#1331), the same on every device of the account; with Ranked Turbo on also that one (#2926). Built field by field: no account id.
 * `rateLimit: false` like the other account routes (session, saves, board entry): a read must not spend the device's sync budget.
 */
export function ratingRoutes(app: FastifyInstance, deps: DepsOf<'hashSecret' | 'rankedTurbo', 'accounts' | 'ratings'>, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  app.get(ROUTES.accountRating.path, { config: { rateLimit: false, surface: 'rating' as const } }, async (req, reply): Promise<AccountRating> => {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const classic = standing(await deps.store.ratings.read(proof, device));
    return deps.rankedTurbo ? { ...classic, turbo: standing(await deps.store.ratings.read(proof, device, 'turbo')) } : classic;
  });
}
