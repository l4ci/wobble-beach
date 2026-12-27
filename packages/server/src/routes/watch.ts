import type { FastifyInstance } from 'fastify';
import { parseWatchClientMsg, ROUTES, WATCH_PASS_SCHEME, type WatchServerMsg } from '@wobble/shared';
import { clientKey, signalSocketKey } from '../client-ip';
import { createSignalAdmission } from '../signal-admission';
import { guarded } from '../socket-guard';
import { createWatchHub, type Viewer, type WatchHub, type WatchHubOptions } from '../watch';

/** Spectator sockets: per match, in total, per address at once, and new ones per address and minute. `openMs`: how long one may stay without naming its match. `lingerMs`: how long the players go on sending after the last one left. Apart from the players' `/signal` sockets. */
export interface WatchLimits { perMatch: number; total: number; perIp: number; connectsPerMinute: number; openMs: number; lingerMs?: number }
const DEFAULT_WATCH_LIMITS: WatchLimits = { perMatch: 100, total: 500, perIp: 20, connectsPerMinute: 30, openMs: 10_000 };
const PUMP_MS = 250, MAX_MESSAGE_BYTES = 256;
/** Reads of the list per address and minute: an open list reads every 10 s, and many phones can share one address. */
const LISTS_PER_MINUTE = 240;

/** `GET /watch/matches`: the running matches the caller may watch. `GET /watch` (WebSocket): `open` names one of them, then the server sends what it is built from and its inputs, 5 s late. A spectator has nothing else to say. Both work without an account; a signed-in player names the pass of the presence socket. */
export function watchRoutes(app: FastifyInstance, clock: { now(): number; pingMs: number }, player: WatchHubOptions['player'], limits: Partial<WatchLimits> = {}): WatchHub {
  const { perMatch, total, perIp, connectsPerMinute, openMs, lingerMs } = { ...DEFAULT_WATCH_LIMITS, ...limits };
  const hub = createWatchHub({ now: clock.now, perMatch, total, player, lingerMs });
  const admission = createSignalAdmission({ signalSocketsTotal: total, signalSocketsPerIp: perIp }, null);
  const live = new Map<{ terminate(): void; ping(): void }, boolean>();
  const pump = setInterval(() => hub.pump(), PUMP_MS);
  const pinger = setInterval(() => {
    for (const [socket, alive] of live) { if (!alive) socket.terminate(); else { live.set(socket, false); socket.ping(); } }
  }, clock.pingMs);
  pump.unref(); pinger.unref();
  app.addHook('onClose', async () => { clearInterval(pump); clearInterval(pinger); });

  app.get<{ Querystring: { sim?: string } }>(ROUTES.watchMatches.path, {
    config: { rateLimit: { max: LISTS_PER_MINUTE, timeWindow: '1 minute', keyGenerator: req => `watch-list:${clientKey(req.ip)}` } },
  }, async (req, reply) => {
    if (!/^\d{1,6}$/.test(req.query.sim ?? '')) return reply.code(400).send({ error: 'invalid-sim' });
    const named = req.headers.authorization;
    return reply.header('Cache-Control', 'no-store').send(hub.list(Number(req.query.sim), named?.startsWith(WATCH_PASS_SCHEME) ? named.slice(WATCH_PASS_SCHEME.length) : undefined));
  });

  app.get('/watch', {
    websocket: true,
    onRequest: async (req, reply) => { if (!admission.allows(signalSocketKey(req.ip))) return reply.code(429).send({ error: 'too-many-connections' }); },
    config: { rateLimit: { max: connectsPerMinute, timeWindow: '1 minute', keyGenerator: req => `watch:${clientKey(req.ip)}` } },
  }, (socket, req) => {
    const free = admission.reserve(signalSocketKey(req.ip)), closed = admission.upgraded();
    const viewer: Viewer = {
      send: raw => { if (socket.readyState === socket.OPEN) socket.send(raw); },
      get buffered() { return socket.bufferedAmount; },
      close: () => socket.close(1000, 'end'),
    };
    const fail = (code: Extract<WatchServerMsg, { t: 'error' }>['code']): void => { viewer.send(JSON.stringify({ t: 'error', code } satisfies WatchServerMsg)); viewer.close(); };
    let opened = false;
    const silent = setTimeout(() => { fail('bad-request'); }, openMs);
    live.set(socket, true);
    socket.on('pong', () => { live.set(socket, true); });
    socket.on('message', guarded('watch', socket, (raw: Buffer, isBinary: boolean) => {
      const msg = isBinary || opened || raw.length > MAX_MESSAGE_BYTES ? null : parseWatchClientMsg(raw.toString('utf8'));
      if (!msg) { fail('bad-request'); return; }
      opened = true; clearTimeout(silent);
      const result = hub.open(msg.id, viewer, msg.pass);
      if (result !== 'ok') fail(result);
    }));
    socket.on('close', () => { clearTimeout(silent); live.delete(socket); hub.leave(viewer); free(); closed(); });
  });
  return hub;
}
