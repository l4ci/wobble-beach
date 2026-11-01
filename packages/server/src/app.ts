import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { DEFAULT_LIMITS, type Limits } from './config';
import { devicesRoutes } from './routes/devices';
import { deviceLookup, syncRoutes } from './routes/sync';
import type { DocStore } from './store';

export interface AppDeps {
  store: DocStore;
  hashSecret(secret: string): string;
  newSecret(): string;
  limits?: Limits;
  /** Trust X-Forwarded-For (set behind Caddy), so the per-IP limit sees the client, not the proxy. */
  trustProxy?: boolean;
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
  devicesRoutes(app, deps, limits);
  syncRoutes(app, deps, limits, deviceOf);
  return app;
}
