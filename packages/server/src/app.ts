import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { DEFAULT_LIMITS, type Limits } from './config';
import { devicesRoutes } from './routes/devices';
import { syncRoutes } from './routes/sync';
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
  // Opt-in per route (global: false): each route sets its own window and key.
  await app.register(rateLimit, { global: false });
  devicesRoutes(app, deps, limits);
  syncRoutes(app, deps, limits);
  return app;
}
