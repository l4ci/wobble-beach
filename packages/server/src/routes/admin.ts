import { ROUTES, type AdminStats } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app';

/** Every read uses the same live account guard and budget as /account. */
export function adminRoutes(app: FastifyInstance, deps: AppDeps, roomStats: (now: number) => Promise<NonNullable<AdminStats['rooms']>>): void {
  app.get(ROUTES.adminStats.path, { config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await app.accountGuard.requireSession(req, reply);
    if (!session) return;
    if (!session.isAdmin) return reply.code(403).send({ error: 'forbidden' });
    const now = (deps.auth?.now ?? Date.now)();
    try {
      const [accounts, rest, rooms] = await Promise.all([deps.auth!.store.stats(now), deps.store.admin.stats(now), roomStats(now)]);
      const result: AdminStats = { asOf: new Date(now).toISOString(), accounts, ...rest, rooms };
      return result;
    } catch {
      return reply.code(503).send({ error: 'stats-unavailable' });
    }
  });
}
