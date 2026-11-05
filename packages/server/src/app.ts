import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { DEFAULT_LIMITS, SIGNAL_IDLE_MS, type Limits, type TurnConfig } from './config';
import { iceRoutes } from './routes/ice';
import { devicesRoutes } from './routes/devices';
import { previewRoutes } from './routes/preview';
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

const FAILURE_REASONS = ['timeout', 'ice-failed', 'not-found', 'full', 'signaling-closed', 'peer-left', 'queue-full',
  'handshake-version', 'handshake-invalid', 'handshake-closed', 'handshake-timeout', 'transport-error', 'handshake-error'];
const ICE_STATES = ['new', 'checking', 'connected', 'completed', 'disconnected', 'failed', 'closed'];
const GATHERING_STATES = ['new', 'gathering', 'complete'];
const CANDIDATE_TYPES = ['host', 'srflx', 'prflx', 'relay', 'mdns', 'unknown'];
interface FailureReport {
  reason: string; role: string; elapsedMs: number; ice: string[]; gathering: string[];
  local: string[]; remote: string[]; build: string; browser: string; iceServers?: string;
}
function isFailureReport(value: unknown): value is FailureReport {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = ['reason', 'role', 'elapsedMs', 'ice', 'gathering', 'local', 'remote', 'build', 'browser'];
  const oneOf = (x: unknown, allowed: readonly string[]) => typeof x === 'string' && allowed.includes(x);
  const names = (x: unknown, allowed: readonly string[]) => Array.isArray(x) && x.length <= allowed.length
    && new Set(x).size === x.length && x.every(s => oneOf(s, allowed));
  return Object.keys(v).every(k => keys.includes(k) || k === 'iceServers') && keys.every(k => Object.hasOwn(v, k))
    && (!Object.hasOwn(v, 'iceServers') || (typeof v.iceServers === 'string' && v.iceServers.length <= 64
      && /^stun x[0-9]{1,2}, (?:turn x[0-9]{1,2}|turn unavailable) \((?:api|fallback)\); relay local [0-9]{1,2}, remote [0-9]{1,2}$/.test(v.iceServers)))
    && oneOf(v.reason, FAILURE_REASONS) && oneOf(v.role, ['host', 'guest', 'quick'])
    && typeof v.elapsedMs === 'number' && Number.isInteger(v.elapsedMs) && v.elapsedMs >= 0 && v.elapsedMs <= 86_400_000
    && names(v.ice, ICE_STATES) && names(v.gathering, GATHERING_STATES)
    && names(v.local, CANDIDATE_TYPES) && names(v.remote, CANDIDATE_TYPES)
    && typeof v.build === 'string' && /^(?:[a-f0-9]{12}|unknown)$/.test(v.build)
    && oneOf(v.browser, ['chromium', 'firefox', 'safari', 'other']);
}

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
  turn?: TurnConfig;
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
    // Reject obsolete save clients before readiness, authentication, body parsing or rate-limit lookups.
    if(path==='/sync'||path==='/account/saves'||path.startsWith('/account/saves/')) {
      return reply.header('Cache-Control','no-store').code(426).send({error:'save-upgrade-required'});
    }
    if(path==='/connect-failures'){
      // Anonymous reports may come from another origin than the page (dev, tests): open this one route, no credentials.
      reply.header('access-control-allow-origin','*');
      if(req.method==='OPTIONS')return reply.code(204).headers({'access-control-allow-methods':'POST','access-control-allow-headers':'content-type','access-control-max-age':'600'}).send();
    }
    const cloud=path==='/devices'||path==='/v2/sync'||path==='/v2/account/saves'||path.startsWith('/v2/account/saves/')||path==='/account'||path.startsWith('/account/')||path==='/admin/stats'||path==='/replays/share';
    if((!runtimeReady||deps.cloudReady?.()===false) && cloud) {
      return reply.code(503).send({error:'cloud-unavailable'});
    }
    if(cloud&&req.headers.authorization)await deviceOf(req);
  });
  // One shared budget per device for every route without its own config (GET and POST /v2/sync): routes with a
  // route-level rateLimit get a separate child store, which would double the budget. Callers without a valid
  // secret share their IP's bucket. POST /devices sets its own per-IP window.
  await app.register(rateLimit, {
    global: true,
    max: limits.requestsPerMinute,
    timeWindow: '1 minute',
    keyGenerator: async req => { const device = await deviceOf(req); return device ? `device:${device}` : `ip:${req.ip}`; },
  });
  await app.register(websocket, { options: { maxPayload: limits.bodyBytes } }); // the hard cap; the route answers anything over 16 KiB itself
  iceRoutes(app, deps.turn ?? { urls: [], secret: '' }, deps.signal?.now ?? Date.now);
  app.post('/connect-failures', {
    bodyLimit: 1024,
    // A separate global budget bounds log volume without retaining IP/device keys or looking up credentials.
    config: { rateLimit: { max: 10, timeWindow: '1 minute', keyGenerator: () => 'connect-failures' } },
  }, async (req, reply) => {
    if (!isFailureReport(req.body)) return reply.code(400).send({ error: 'invalid-report' });
    const { reason, role, elapsedMs, ice, gathering, local, remote, build, browser, iceServers } = req.body;
    // Fastify's request logger is disabled. Only this allowlisted JSON reaches stdout, never request metadata.
    console.info(JSON.stringify({ event: 'connect-failure', reason, role, elapsedMs, ice, gathering, local, remote, build, browser,
      ...(iceServers !== undefined ? { iceServers } : {}) }));
    return reply.code(204).send();
  });
  accountsRoutes(app, deps);
  accountSavesRoutes(app, deps, deviceOf);
  accountDeletionRoutes(app,deps,()=>{runtimeReady=false;});
  devicesRoutes(app, deps, limits);
  syncRoutes(app, deps, limits, deviceOf);
  const metrics = createRoomMetrics(deps.metrics?.store ?? memoryRoomMetricsStore(), deps.signal?.now ?? deps.auth?.now ?? Date.now, deps.metrics);
  const rooms = signalRoutes(app, limits, { now: deps.signal?.now ?? Date.now, idleMs: deps.signal?.idleMs ?? SIGNAL_IDLE_MS }, metrics.observe);
  replaysRoutes(app, deps, deviceOf);
  previewRoutes(app, rooms);
  adminRoutes(app, deps, async now => { rooms.sweep(); return metrics.snapshot(now, rooms.size); });
  app.addHook('onClose', async () => { await metrics.close(); });
  return app;
}
