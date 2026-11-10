import { parseClientMsg, SIGNAL_MAX_BYTES, type ServerMsg } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import { SIGNAL_MAX_BUFFERED_BYTES, type Limits } from '../config';
import { clientKey } from '../client-ip';
import { createRooms, type Member, type Rooms } from '../rooms';
import { createBudget, sendBounded } from '../signal-budget';

const SWEEP_EVERY_MS = 10_000;

/** The build id the client sends: `buildId` in vite.config.ts, 12 lowercase hex. Anything else cannot match a real player and would only fill the quick queue. */
const CLIENT_BUILD_ID = /^[0-9a-f]{12}$/;

/**
 * `GET /signal` (WebSocket): rooms by 4-character code, and a pass-through of `signal` messages between the two
 * members. Takes no device token; connections are limited per IP.
 */
export function signalRoutes(app: FastifyInstance, limits: Limits, clock: { now(): number; idleMs: number }, observe: (kind: 'code' | 'quick') => void = () => {}): Rooms {
  const sockets = new Map<Member, { close(code: number, reason: string): void }>();
  // Every sweep reports here, also the ones a create, join or quick runs: an expired member must not keep an open socket.
  const rooms = createRooms({ ...clock, quickKeys: limits.signalQuickKeys, quickPerOwner: limits.signalQuickPerIp, onExpire: ms => { for (const m of ms) { m.send({ t: 'error', code: 'expired' }); sockets.get(m)?.close(1000, 'room expired'); } } });
  // Budgets for sockets that are already accepted: the connect rate limit below says nothing about what one socket sends.
  const perConnection = createBudget(clock.now, { messages: limits.signalMessagesPerMinute, bytes: limits.signalBytesPerMinute });
  const perIp = createBudget(clock.now, { messages: limits.signalMessagesPerMinutePerIp, bytes: limits.signalBytesPerMinutePerIp });
  const joins = createBudget(clock.now, { messages: limits.signalJoinsPerMinute, bytes: Infinity });
  const joinsPerIp = createBudget(clock.now, { messages: limits.signalJoinsPerMinutePerIp, bytes: Infinity });
  let nextConnection = 0;

  const timer = setInterval(() => {
    rooms.sweep();
    perIp.prune();
    joins.prune();
    joinsPerIp.prune();
  }, SWEEP_EVERY_MS);
  timer.unref();
  app.addHook('onClose', async () => { clearInterval(timer); });

  app.get('/signal', {
    websocket: true,
    config: { rateLimit: { max: limits.signalConnectsPerMinutePerIp, timeWindow: '1 minute', keyGenerator: req => `signal:${clientKey(req.ip)}` } },
  }, (socket, req) => {
    const id = `c${nextConnection++}`;
    const ipKey = clientKey(req.ip);
    const member: Member = { send: msg => sendBounded(socket, JSON.stringify(msg), SIGNAL_MAX_BUFFERED_BYTES) };
    sockets.set(member, socket);
    const fail = (code: Extract<ServerMsg, { t: 'error' }>['code']) => member.send({ t: 'error', code });

    socket.on('message', (raw: Buffer, isBinary: boolean) => {
      // Both budgets are charged for every message, parsed or not, so garbage and failed joins cost as much as real traffic.
      const withinConnection = perConnection.take(id, raw.length);
      const withinIp = perIp.take(ipKey, raw.length);
      if (!withinConnection || !withinIp) { socket.close(1008, 'rate-limited'); return; }
      if (raw.length > SIGNAL_MAX_BYTES) { fail('too-large'); socket.close(1009, 'too-large'); return; }
      const msg = isBinary ? null : parseClientMsg(raw.toString('utf8'));
      if (!msg) { fail('bad-request'); return; }
      switch (msg.t) {
        case 'create': {
          const r = rooms.create(member, msg.name === undefined ? undefined : { name: msg.name, lang: msg.lang ?? 'en' });
          if ('error' in r) fail(r.error); else { observe('code'); member.send({ t: 'room', code: r.code }); }
          break;
        }
        case 'join': {
          if (!joins.take(id, 0) || !joinsPerIp.take(ipKey, 0)) { socket.close(1008, 'rate-limited'); return; }
          const r = rooms.join(msg.code.toUpperCase(), member);
          if ('error' in r) fail(r.error); else member.send({ t: 'joined', code: msg.code.toUpperCase(), role: r.role });
          break;
        }
        case 'quick': {
          if (!joins.take(id, 0) || !joinsPerIp.take(ipKey, 0)) { socket.close(1008, 'rate-limited'); return; }
          if (!CLIENT_BUILD_ID.test(msg.build)) { fail('bad-request'); break; }
          const r = rooms.quick(member, msg.build, ipKey);
          if ('error' in r) fail(r.error);
          else if (r.waiting) { observe('quick'); member.send({ t: 'room', code: r.code }); }
          else member.send({ t: 'joined', code: r.code, role: r.role });
          break;
        }
        case 'signal':
          if (!rooms.relay(member, msg.data)) fail('bad-request');
          break;
        case 'leave':
          rooms.leave(member);
          break;
      }
    });
    socket.on('close', () => { rooms.leave(member); sockets.delete(member); perConnection.release(id); });
  });
  return rooms;
}
