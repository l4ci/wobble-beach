import type { FastifyInstance } from 'fastify';
import { describeError } from '../error-log';

/** Public path is `/api/healthz`: the edge proxy strips `/api`. */
export const HEALTH_PATH = '/healthz';

export interface HealthDeps {
  /** Resolves when the database answers (`SELECT 1`), rejects otherwise. Absent: no database to check (memory store). */
  ping?: () => Promise<void>;
  /** False while cloud and accounts are locked (deletion journal fault). */
  cloudReady?: () => boolean;
}

/**
 * Liveness plus database check. 200 only when the database answers; the body says whether cloud and accounts are
 * ready (a locked cloud is not an outage: signaling still works, so the status stays 200). No identifiers in the body.
 * The route is exempt from the rate limit: probes must not be throttled, and it reads nothing caller-specific.
 */
export function healthRoutes(app: FastifyInstance, deps: HealthDeps): void {
  app.get(HEALTH_PATH, { config: { rateLimit: false } }, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const cloud = deps.cloudReady?.() !== false;
    try { await deps.ping?.(); } catch (e) {
      console.error(`health check failed: database ${describeError(e)}`);
      return reply.code(503).send({ status: 'unavailable', database: false, cloud });
    }
    return { status: 'ok', database: true, cloud };
  });
}
