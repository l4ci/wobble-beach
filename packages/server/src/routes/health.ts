import type { FastifyInstance } from 'fastify';
import { describeError } from '../error-log';

/** Public path is `/api/healthz`: the edge proxy strips `/api`. */
export const HEALTH_PATH = '/healthz';

export interface HealthDeps {
  /** Resolves when the database answers (`SELECT 1`), rejects otherwise. Absent: no database to check (memory store). */
  ping?: () => Promise<void>;
  /** False while cloud and accounts are locked (deletion journal fault). */
  cloudReady?: () => boolean;
  /** Release version (from the image build argument). Absent: the body omits it. */
  version?: string;
}

/**
 * Liveness plus database check. 200 only when the database answers; the body says whether cloud and accounts are
 * ready (a locked cloud is not an outage: signaling still works, so the status stays 200). No identifiers in the body, only the release version when known.
 * The route is exempt from the rate limit: probes must not be throttled, and it reads nothing caller-specific.
 */
export function healthRoutes(app: FastifyInstance, deps: HealthDeps): void {
  app.get(HEALTH_PATH, { config: { rateLimit: false } }, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const cloud = deps.cloudReady?.() !== false;
    const version = deps.version ? { version: deps.version } : {};
    try { await deps.ping?.(); } catch (e) {
      console.error(`health check failed: database ${describeError(e)}`);
      return reply.code(503).send({ status: 'unavailable', database: false, cloud, ...version });
    }
    return { status: 'ok', database: true, cloud, ...version };
  });
}
