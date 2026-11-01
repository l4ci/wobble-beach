import Fastify, { type FastifyInstance } from 'fastify';
import { devicesRoutes } from './routes/devices';
import { syncRoutes } from './routes/sync';
import type { DocStore } from './store';

export interface AppDeps {
  store: DocStore;
  hashSecret(secret: string): string;
  newSecret(): string;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify();
  devicesRoutes(app, deps);
  syncRoutes(app, deps);
  return app;
}
