import { parseClientMsg, SIGNAL_MAX_BYTES, type ServerMsg } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { Limits } from '../config';
import { createRooms, type Member } from '../rooms';

const SWEEP_EVERY_MS = 10_000;

/**
 * `GET /signal` (WebSocket): rooms by 4-character code, and a pass-through of `signal` messages between the two
 * members. Takes no device token; connections are limited per IP.
 */
export function signalRoutes(app: FastifyInstance, limits: Limits, clock: { now(): number; idleMs: number }): void {
  const rooms = createRooms(clock);
  const sockets = new Map<Member, { close(code: number, reason: string): void }>();

  const timer = setInterval(() => {
    for (const m of rooms.sweep()) sockets.get(m)?.close(1000, 'room expired');
  }, SWEEP_EVERY_MS);
  timer.unref();
  app.addHook('onClose', async () => { clearInterval(timer); });

  app.get('/signal', {
    websocket: true,
    config: { rateLimit: { max: limits.signalConnectsPerMinutePerIp, timeWindow: '1 minute', keyGenerator: req => `signal:${req.ip}` } },
  }, socket => {
    const member: Member = { send: msg => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg)); } };
    sockets.set(member, socket);
    const fail = (code: Extract<ServerMsg, { t: 'error' }>['code']) => member.send({ t: 'error', code });

    socket.on('message', (raw: Buffer, isBinary: boolean) => {
      if (raw.length > SIGNAL_MAX_BYTES) { fail('too-large'); socket.close(1009, 'too-large'); return; }
      const msg = isBinary ? null : parseClientMsg(raw.toString('utf8'));
      if (!msg) { fail('bad-request'); return; }
      switch (msg.t) {
        case 'create': {
          const r = rooms.create(member);
          if ('error' in r) fail(r.error); else member.send({ t: 'room', code: r.code });
          break;
        }
        case 'join': {
          const r = rooms.join(msg.code.toUpperCase(), member);
          if ('error' in r) fail(r.error); else member.send({ t: 'joined', code: msg.code.toUpperCase(), role: r.role });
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
    socket.on('close', () => { rooms.leave(member); sockets.delete(member); });
  });
}
