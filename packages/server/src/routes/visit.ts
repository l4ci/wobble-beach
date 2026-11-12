import type { FastifyInstance } from 'fastify';
import { ROUTES, VISIT_BODY_BYTES } from '@wobble/shared';
import { clientKey } from '../client-ip';
import type { VisitRecorder } from '../visit-recorder';

export const VISIT_MESSAGES_PER_MINUTE = 60, VISIT_STARTS_PER_MINUTE = 10;
const WINDOW_MS = 60_000, MAX_KEYS = 10_000;

/**
 * `POST /visit`: public, no device or account, not a cloud path. Answers 204 as soon as the message is queued; the store write
 * happens later. Both per-IP budgets live in memory only: the address is never stored, logged or kept next to a visit id.
 */
export function visitRoutes(app: FastifyInstance, recorder: VisitRecorder, now: () => number): void {
  const starts = new Map<string, { n: number; resetAt: number }>();
  /** One more new visit from this address; false once it is past its budget for the window. */
  function allowStart(key: string): boolean {
    const t = now();
    if (starts.size >= MAX_KEYS) {
      for (const [k, w] of starts) if (w.resetAt <= t) starts.delete(k);
      if (starts.size >= MAX_KEYS) starts.delete(starts.keys().next().value!);
    }
    let w = starts.get(key);
    if (!w || w.resetAt <= t) { w = { n: 0, resetAt: t + WINDOW_MS }; starts.set(key, w); }
    return ++w.n <= VISIT_STARTS_PER_MINUTE;
  }
  // Own scope: the text/plain parser (navigator.sendBeacon with a string body) stays off every other route.
  void app.register(async scope => {
    scope.addContentTypeParser('text/plain', { parseAs: 'string' }, (_req, body, done) => {
      try { done(null, JSON.parse(body as string)); } catch { done(null, undefined); } // an unreadable body fails the guard below: 400
    });
    scope.post(ROUTES.visit.path, {
      bodyLimit: VISIT_BODY_BYTES,
      config: { rateLimit: { max: VISIT_MESSAGES_PER_MINUTE, timeWindow: '1 minute', keyGenerator: req => `visit:${clientKey(req.ip)}` } },
    }, async (req, reply) => {
      if (!ROUTES.visit.req(req.body)) return reply.code(400).send({ error: 'invalid-visit' });
      if (req.body.first && !allowStart(clientKey(req.ip))) return reply.code(429).header('retry-after', '60').send({ error: 'rate-limited' });
      recorder.observe(req.body);
      return reply.code(204).send();
    });
  });
}
