import { createHmac, randomBytes } from 'node:crypto';
import { ROUTES } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import { clientKey } from '../client-ip';
import { ICE_RATE_WINDOW, ICE_REQUESTS_PER_MINUTE_PER_IP, TURN_TTL_SECONDS, type TurnConfig } from '../config';

/** Mirrors the browser's STUN-only fallback; the server never ships its shared TURN secret. */
const STUN_URL = 'stun:stun.l.google.com:19302';

export function iceRoutes(app: FastifyInstance, turn: TurnConfig, now: () => number = Date.now): void {
  app.get(ROUTES.ice.path, {
    // Guests need no device registration. Rate-limit by IP without a credential lookup.
    // Above the limit the route answers 429 and the browser quietly falls back to its STUN-only list.
    config: { rateLimit: { max: ICE_REQUESTS_PER_MINUTE_PER_IP, timeWindow: ICE_RATE_WINDOW, keyGenerator: req => `ice:ip:${clientKey(req.ip)}` } },
  }, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const iceServers: Array<{ urls: string | readonly string[]; username?: string; credential?: string }> = [{ urls: STUN_URL }];
    if (turn.secret && turn.urls.length) {
      const username = `${Math.floor(now() / 1000) + TURN_TTL_SECONDS}:${randomBytes(16).toString('hex')}`;
      const credential = createHmac('sha1', turn.secret).update(username).digest('base64');
      iceServers.push({ urls: turn.urls, username, credential });
    }
    return { iceServers, ttlSeconds: TURN_TTL_SECONDS };
  });
}
