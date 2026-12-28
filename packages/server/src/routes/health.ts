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
  /**
   * Set only while `ECONOMY_LIVE=1` (#1530): resolves whether the economy is live (an epoch is open). The body then says
   * `economy: 'live'` or `'closed'`, so a failed or deferred opening shows without the log. Absent: the body omits it.
   */
  economyLive?: () => Promise<boolean>;
  /** Cloudflare's relay (#3004): the body says `relay` with `starting`, `ok`, `failing`, `used-up` or `fallback` (our own relay took over). The status stays 200: direct matches go on. Undefined (our own relay): the body omits it. */
  relay?: () => string | undefined;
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
    const state = deps.relay?.(), relay = state ? { relay: state } : {};
    let economy = {};
    try {
      await deps.ping?.();
      if (deps.economyLive) economy = { economy: (await deps.economyLive()) ? 'live' : 'closed' };
    } catch (e) {
      console.error(`health check failed: database ${describeError(e)}`);
      return reply.code(503).send({ status: 'unavailable', database: false, cloud, ...relay, ...version });
    }
    return { status: 'ok', database: true, cloud, ...economy, ...relay, ...version };
  });
}
