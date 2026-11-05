import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { DEFAULT_LIMITS, SIGNAL_IDLE_MS, type Limits } from './config';
import { devicesRoutes } from './routes/devices';
import { signalRoutes } from './routes/signal';
import { deviceLookup, syncRoutes } from './routes/sync';
import type { DocStore } from './store';
import { accountsRoutes, type AuthDeps } from './routes/accounts';
import { accountSavesRoutes } from './routes/account-saves';
import { accountDeletionRoutes, type AccountDeletionDeps } from './routes/account-deletion';
import { CloudDeletedError, CloudUnavailableError } from './store';
import type { AccountSaveLimits } from './account-save-store';
import { replaysRoutes } from './routes/replays';
import { adminRoutes } from './routes/admin';
import { createRoomMetrics } from './room-metrics';
import { memoryRoomMetricsStore, type RoomMetricsStore } from './room-metrics-store';

export interface AppDeps {
  store: DocStore;
  auth?: AuthDeps;
  accountLimits?: AccountSaveLimits;
  deletion?: AccountDeletionDeps;
  /** Fail closed until external deletion-journal reconciliation finishes. Signaling remains available. */
  cloudReady?: () => boolean;
  hashSecret(secret: string): string;
  newSecret(): string;
  limits?: Limits;
  /** Trust X-Forwarded-For (set behind Caddy), so the per-IP limit sees the client, not the proxy. */
  trustProxy?: boolean;
  /** Signaling rooms: the clock and the idle lifetime of a room with one member. Tests pass a fake clock. */
  signal?: { now?: () => number; idleMs?: number };
  metrics?: { store: RoomMetricsStore; queueLimit?: number; flushEveryMs?: number; waitMs?: number };
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const limits = deps.limits ?? DEFAULT_LIMITS;
  const app = Fastify({ bodyLimit: limits.bodyBytes, trustProxy: deps.trustProxy ?? false });
  let runtimeReady=true;
  const deviceOf = deviceLookup(deps);
  app.setErrorHandler((error,_req,reply)=>{
    if(error instanceof CloudDeletedError)return reply.code(410).send({error:'cloud-deleted'});
    if(error instanceof CloudUnavailableError)return reply.code(503).send({error:'cloud-unavailable'});
    return reply.send(error);
  });
  app.addHook('onRequest', async (req,reply) => {
    const path=req.url.split('?')[0];
    const cloud=path==='/devices'||path==='/sync'||path==='/account'||path.startsWith('/account/')||path==='/admin/stats'||path==='/replays/share';
    if((!runtimeReady||deps.cloudReady?.()===false) && cloud) {
      return reply.code(503).send({error:'cloud-unavailable'});
    }
    if(cloud&&req.headers.authorization)await deviceOf(req);
  });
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
  accountSavesRoutes(app, deps, deviceOf);
  accountDeletionRoutes(app,deps,()=>{runtimeReady=false;});
  devicesRoutes(app, deps, limits);
  syncRoutes(app, deps, limits, deviceOf);
  const metrics = createRoomMetrics(deps.metrics?.store ?? memoryRoomMetricsStore(), deps.signal?.now ?? deps.auth?.now ?? Date.now, deps.metrics);
  const rooms = signalRoutes(app, limits, { now: deps.signal?.now ?? Date.now, idleMs: deps.signal?.idleMs ?? SIGNAL_IDLE_MS }, metrics.observe);
  replaysRoutes(app, deps, deviceOf);
  adminRoutes(app, deps, async now => { rooms.sweep(); return metrics.snapshot(now, rooms.size); });
  app.addHook('onClose', async () => { await metrics.close(); });
  return app;
}
