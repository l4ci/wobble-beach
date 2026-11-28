import { ROUTES, type AdminStats } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app';
import { parseAdminAccountCursor } from '../admin-accounts';
import { AuthError } from '../http/auth';
import { growthDays } from '../admin-store';

/** Every read uses the same live account guard and budget as /account. */
export function adminRoutes(app: FastifyInstance, deps: AppDeps, roomStats: (now: number) => Promise<NonNullable<AdminStats['rooms']>>, trackingStats: (now: number) => Promise<NonNullable<AdminStats['tracking']>>): void {
  if (deps.store.admin.linkedDevices) deps.auth?.store.bindDeviceCounts?.(deps.store.admin.linkedDevices.bind(deps.store.admin));
  app.get<{ Querystring: { cursor?: string } }>(ROUTES.adminAccounts.path, { config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await app.accountGuard.requireSession(req);
    if (!session.isAdmin) throw new AuthError(403, 'forbidden');
    const raw = req.query.cursor;
    const cursor = typeof raw === 'string' ? parseAdminAccountCursor(raw) : null;
    if (raw !== undefined && !cursor) return reply.code(400).send({ error: 'invalid-cursor' });
    try {
      const page = await deps.auth!.store.accountsPage(cursor);
      return { asOf: new Date(app.now()).toISOString(), ...page };
    } catch {
      return reply.code(503).send({ error: 'accounts-unavailable' });
    }
  });
  app.get(ROUTES.adminStats.path, { config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await app.accountGuard.requireSession(req);
    if (!session.isAdmin) throw new AuthError(403, 'forbidden');
    const now = app.now();
    try {
      const [accounts, rest, rooms, tracking, newAccounts, newDevices] = await Promise.all([deps.auth!.store.stats(now), deps.store.admin.stats(now), roomStats(now), trackingStats(now).catch(() => ({ coverage: 'unavailable' as const })), deps.auth!.store.accountsPerDay(now), deps.store.admin.devicesPerDay(now)]);
      const growth = { window: 'utc-days' as const, days: growthDays(now, newAccounts, newDevices) };
      const result: AdminStats = { asOf: new Date(now).toISOString(), accounts, ...rest, rooms, tracking, growth };
      return result;
    } catch {
      return reply.code(503).send({ error: 'stats-unavailable' });
    }
  });
}
