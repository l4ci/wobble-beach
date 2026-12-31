import type { FastifyInstance } from 'fastify';
import { describeError, errorKind } from '../error-log';

/** Public path is `/api/healthz`: the edge proxy strips `/api`. */
export const HEALTH_PATH = '/healthz';

export const WRITE_PROBE_MS = 60_000;

export interface HealthDeps {
  /** Resolves when the database answers (`SELECT 1`), rejects otherwise. Absent: no database to check (memory store). */
  ping?: () => Promise<void>;
  /** Rejects when the database takes no writes (`probeWrite`). Run on a timer, never per request. */
  probeWrite?: () => Promise<void>;
  /** The interval of that check; absent: `WRITE_PROBE_MS`. */
  writeProbeMs?: number;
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
 * A database that takes no writes adds `dbWrite: false` and keeps the status 200: the API container and `web` must not
 * turn unhealthy for a full disk. `deploy/healthcheck-ping.sh` raises the alarm from that field (#3155).
 * The route is exempt from the rate limit: probes must not be throttled, and it reads nothing caller-specific.
 */
export function healthRoutes(app: FastifyInstance, deps: HealthDeps): void {
  let writable = true;
  const probe = deps.probeWrite;
  if (probe) {
    let running = false;
    const fail = (why: string): void => { writable = false; console.error(`database write check failed: ${why}`); };
    const run = async (): Promise<void> => {
      // A write that is still open after a whole interval counts as failed: a stuck disk answers nothing.
      if (running) { fail('no answer'); return; }
      running = true;
      try { await probe(); writable = true; } catch (e) { fail(errorKind(e)); } finally { running = false; }
    };
    const timer = setInterval(() => { void run(); }, deps.writeProbeMs ?? WRITE_PROBE_MS);
    timer.unref();
    app.addHook('onReady', async () => { void run(); });
    app.addHook('onClose', async () => { clearInterval(timer); });
  }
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
    return { status: 'ok', database: true, cloud, ...(writable ? {} : { dbWrite: false }), ...economy, ...relay, ...version };
  });
}
