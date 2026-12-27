import type { FastifyInstance } from 'fastify';
import { PLAYTEST_BODY_BYTES, ROUTES, type PlaytestState } from '@wobble/shared/protocol';
import { clientKey } from '../client-ip';
import { createFixedWindow } from '../fixed-window';
import { isEmptyVote, type PlaytestStore } from '../playtest-store';

export const PLAYTEST_VOTES_PER_MINUTE = 6, PLAYTEST_VOTES_PER_HOUR = 40;
/** Votes of all addresses together in an hour. Past `PLAYTEST_TOTAL_REPEATS` only an address without a vote in this hour gets in. */
export const PLAYTEST_TOTAL_PER_HOUR = 600, PLAYTEST_TOTAL_REPEATS = 400;
const HOUR_MS = 60 * 60 * 1000;

/** The total of an hour, in memory. A deletion never asks here, so a player can always take a vote back. */
function createTotal(now: () => number) {
  let start = now(), taken = 0;
  const voted = new Set<string>();
  return (address: string): boolean => {
    if (now() - start >= HOUR_MS) { start = now(); taken = 0; voted.clear(); }
    if (taken >= (voted.has(address) ? PLAYTEST_TOTAL_REPEATS : PLAYTEST_TOTAL_PER_HOUR)) return false;
    taken++; voted.add(address);
    return true;
  };
}

/**
 * `GET /playtest` and `POST /playtest/votes` (#2982): public, no device or account, not a cloud path. Switched off, the server says so and
 * takes no vote and no change, but still deletes: the privacy policy promises that a player can do this at any time. All limits live in
 * memory only: an address is never stored, logged or kept next to a vote.
 */
export function playtestRoutes(app: FastifyInstance, store: PlaytestStore, now: () => number, enabled: boolean, perMinute = PLAYTEST_VOTES_PER_MINUTE): void {
  app.get(ROUTES.playtest.path, (_req, reply) => reply.header('Cache-Control', 'no-store').send({ votes: enabled, online: true } satisfies PlaytestState));
  const hourly = createFixedWindow(now, HOUR_MS, { messages: PLAYTEST_VOTES_PER_HOUR, bytes: Infinity }, false), total = createTotal(now);
  const sweep = setInterval(() => { hourly.prune(); }, HOUR_MS);
  sweep.unref();
  app.addHook('onClose', () => { clearInterval(sweep); });
  app.post(ROUTES.playtestVote.path, {
    bodyLimit: PLAYTEST_BODY_BYTES,
    config: { rateLimit: { max: perMinute, timeWindow: '1 minute', keyGenerator: req => `playtest:${clientKey(req.ip)}` } },
  }, async (req, reply) => {
    if (!ROUTES.playtestVote.req(req.body)) return reply.code(400).send({ error: 'invalid-vote' });
    const deletes = isEmptyVote(req.body), address = clientKey(req.ip);
    if (!enabled && !deletes) return reply.code(404).send({ error: 'playtest-off' });
    if (!hourly.take(address, 0) || (!deletes && !total(address))) return reply.code(429).header('retry-after', '3600').send({ error: 'rate-limited' });
    if (!await store.save(req.body, now())) return reply.code(503).send({ error: 'playtest-full' });
    return reply.code(204).send();
  });
}
