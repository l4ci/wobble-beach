import { createHmac, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { TURN_TTL_SECONDS, type TurnConfig } from '../config';

/** Mirrors the browser's STUN-only fallback; the server never ships its shared TURN secret. */
const STUN_URL = 'stun:stun.l.google.com:19302';

export function iceRoutes(app: FastifyInstance, turn: TurnConfig, now: () => number = Date.now): void {
  app.get('/ice', {
    // Guests need no device registration. Rate-limit by IP without a credential lookup.
    config: { rateLimit: { max: 20, timeWindow: '1 minute', keyGenerator: req => `ice:ip:${req.ip}` } },
  }, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store').header('Access-Control-Allow-Origin', '*');
    const iceServers: Array<{ urls: string | readonly string[]; username?: string; credential?: string }> = [{ urls: STUN_URL }];
    if (turn.secret && turn.urls.length) {
      const username = `${Math.floor(now() / 1000) + TURN_TTL_SECONDS}:${randomBytes(16).toString('hex')}`;
      const credential = createHmac('sha1', turn.secret).update(username).digest('base64');
      iceServers.push({ urls: turn.urls, username, credential });
    }
    return { iceServers, ttlSeconds: TURN_TTL_SECONDS };
  });
}
