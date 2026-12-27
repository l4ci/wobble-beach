import type { FastifyInstance } from 'fastify';
import { PLAYTEST_BODY_BYTES, ROUTES, type PlaytestState } from '@wobble/shared/protocol';
import { clientKey } from '../client-ip';
import { createFixedWindow } from '../fixed-window';
import type { PlaytestStore } from '../playtest-store';

export const PLAYTEST_VOTES_PER_MINUTE = 6, PLAYTEST_VOTES_PER_HOUR = 40;
const HOUR_MS = 60 * 60 * 1000;

/**
 * `GET /playtest` and `POST /playtest/votes` (#2982): public, no device or account, not a cloud path. Switched off, the server says so and
 * takes nothing. Both budgets per address live in memory only: the address is never stored, logged or kept next to a vote.
 */
export function playtestRoutes(app: FastifyInstance, store: PlaytestStore, now: () => number, enabled: boolean): void {
  app.get(ROUTES.playtest.path, (_req, reply) => reply.header('Cache-Control', 'no-store').send({ votes: enabled, online: true } satisfies PlaytestState));
  if (!enabled) return;
  const hourly = createFixedWindow(now, HOUR_MS, { messages: PLAYTEST_VOTES_PER_HOUR, bytes: Infinity }, false);
  const sweep = setInterval(() => { hourly.prune(); }, HOUR_MS);
  sweep.unref();
  app.addHook('onClose', () => { clearInterval(sweep); });
  app.post(ROUTES.playtestVote.path, {
    bodyLimit: PLAYTEST_BODY_BYTES,
    config: { rateLimit: { max: PLAYTEST_VOTES_PER_MINUTE, timeWindow: '1 minute', keyGenerator: req => `playtest:${clientKey(req.ip)}` } },
  }, async (req, reply) => {
    if (!ROUTES.playtestVote.req(req.body)) return reply.code(400).send({ error: 'invalid-vote' });
    if (!hourly.take(clientKey(req.ip), 0)) return reply.code(429).header('retry-after', '3600').send({ error: 'rate-limited' });
    if (!await store.save(req.body, now())) return reply.code(503).send({ error: 'playtest-full' });
    return reply.code(204).send();
  });
}
