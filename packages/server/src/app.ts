import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { DEFAULT_LIMITS, SIGNAL_IDLE_MS, type Limits } from './config';
import { devicesRoutes } from './routes/devices';
import { signalRoutes } from './routes/signal';
import { deviceLookup, syncRoutes } from './routes/sync';
import type { DocStore } from './store';
import { accountsRoutes, type AuthDeps } from './routes/accounts';

export interface AppDeps {
  store: DocStore;
  auth?: AuthDeps;
  hashSecret(secret: string): string;
  newSecret(): string;
  limits?: Limits;
  /** Trust X-Forwarded-For (set behind Caddy), so the per-IP limit sees the client, not the proxy. */
  trustProxy?: boolean;
  /** Signaling rooms: the clock and the idle lifetime of a room with one member. Tests pass a fake clock. */
  signal?: { now?: () => number; idleMs?: number };
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const limits = deps.limits ?? DEFAULT_LIMITS;
  const app = Fastify({ bodyLimit: limits.bodyBytes, trustProxy: deps.trustProxy ?? false });
  const deviceOf = deviceLookup(deps);
  // One shared budget per device for every route without its own config (GET and POST /sync): routes with a
  // route-level rateLimit get a separate child store, which would double the budget. Callers without a valid
  // secret share their IP's bucket. POST /devices sets its own per-IP window.
  await app.register(rateLimit, {
    global: true,
    max: limits.requestsPerMinute,
    timeWindow: '1 minute',
    keyGenerator: async req => { const device = await deviceOf(req); return device ? `device:${device}` : `ip:${req.ip}`; },
  });
  await app.register(websocket, { options: { maxPayload: limits.bodyBytes } }); // the hard cap; the route answers anything over 16 KiB itself
  accountsRoutes(app, deps);
  devicesRoutes(app, deps, limits);
  syncRoutes(app, deps, limits, deviceOf);
  signalRoutes(app, limits, { now: deps.signal?.now ?? Date.now, idleMs: deps.signal?.idleMs ?? SIGNAL_IDLE_MS });
  return app;
}
