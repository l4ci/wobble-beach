import { ROUTES, type AdminStats } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app';
import { AuthError } from '../http/auth';

/** Every read uses the same live account guard and budget as /account. */
export function adminRoutes(app: FastifyInstance, deps: AppDeps, roomStats: (now: number) => Promise<NonNullable<AdminStats['rooms']>>, trackingStats: (now: number) => Promise<NonNullable<AdminStats['tracking']>>): void {
  app.get(ROUTES.adminStats.path, { config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await app.accountGuard.requireSession(req);
    if (!session.isAdmin) throw new AuthError(403, 'forbidden');
    const now = (deps.auth?.now ?? Date.now)();
    try {
      const [accounts, rest, rooms, tracking] = await Promise.all([deps.auth!.store.stats(now), deps.store.admin.stats(now), roomStats(now), trackingStats(now).catch(() => ({ coverage: 'unavailable' as const }))]);
      const result: AdminStats = { asOf: new Date(now).toISOString(), accounts, ...rest, rooms, tracking };
      return result;
    } catch {
      return reply.code(503).send({ error: 'stats-unavailable' });
    }
  });
}
