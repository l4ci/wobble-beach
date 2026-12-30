import type { FastifyInstance } from 'fastify';
import { FEEDBACK_BODY_BYTES, REPLAY_BODY_BYTES, FEEDBACK_ROUTES, type FeedbackReply, type FeedbackState } from '@wobble/shared/protocol';
import { clientKey, registrationNetworkKey } from '../client-ip';
import { replaySize, type FeedbackStore } from '../feedback-store';
import { createFixedWindow } from '../fixed-window';
import { createHourlyTotal } from '../hourly-total';
import { AuthError, cookieSecret } from '../http/auth';

export const FEEDBACK_PER_MINUTE = 6, FEEDBACK_PER_HOUR = 40;
const TOTAL = { total: 600, repeats: 400 }, HOUR_MS = 60 * 60 * 1000;
/** Bytes of replays a day: of one address, and of all. Without the second, a flood could push every older replay out of the store. */
export const FEEDBACK_REPLAY_BYTES_PER_DAY = { address: 4 * 1024 * 1024, all: 40 * 1024 * 1024 };

/**
 * `GET /feedback` and `POST /feedback` (#3096): public, no device. A message with the account needs the login; one without must
 * carry neither a login nor a device key, so a client that sends one by mistake is refused and not believed. Limits live in memory
 * only: an address is never stored, logged or kept next to a message.
 */
export function feedbackRoutes(app: FastifyInstance, store: FeedbackStore, options: { on: boolean; cloudReady: () => boolean; perMinute?: number }): void {
  const now = app.now;
  app.get(FEEDBACK_ROUTES.feedback.path, (_req, reply) => reply.header('Cache-Control', 'no-store').send({ on: options.on } satisfies FeedbackState));
  const hourly = createFixedWindow(now, HOUR_MS, { messages: FEEDBACK_PER_HOUR, bytes: Infinity }, false), total = createHourlyTotal(now, TOTAL);
  const replays = { address: createFixedWindow(now, 24 * HOUR_MS, { messages: Infinity, bytes: FEEDBACK_REPLAY_BYTES_PER_DAY.address }, false),
    all: createFixedWindow(now, 24 * HOUR_MS, { messages: Infinity, bytes: FEEDBACK_REPLAY_BYTES_PER_DAY.all }, false) };
  const sweep = setInterval(() => { hourly.prune(); replays.address.prune(); }, HOUR_MS);
  sweep.unref();
  app.addHook('onClose', () => { clearInterval(sweep); });
  app.post(FEEDBACK_ROUTES.feedbackSend.path, {
    bodyLimit: FEEDBACK_BODY_BYTES + REPLAY_BODY_BYTES,
    config: { quietErrors: true, rateLimit: { max: options.perMinute ?? FEEDBACK_PER_MINUTE, timeWindow: '1 minute', keyGenerator: req => `feedback:${clientKey(req.ip)}` } },
  }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!options.on) return reply.code(404).send({ error: 'feedback-off' });
    const message = req.body;
    if (!FEEDBACK_ROUTES.feedbackSend.req(message)) return reply.code(400).send({ error: 'invalid-feedback' });
    if (!message.account && (req.headers.authorization !== undefined || cookieSecret(req))) return reply.code(400).send({ error: 'login-with-anonymous' });
    if (message.account && !options.cloudReady()) return reply.code(503).send({ error: 'cloud-unavailable' });
    const accountId = message.account ? (await app.accountGuard.requireSession(req)).accountId : null, address = clientKey(req.ip);
    if (!hourly.take(address, 0) || !total(registrationNetworkKey(req.ip))) return reply.code(429).header('retry-after', '3600').send({ error: 'rate-limited' });
    const { bytes, fits } = replaySize(message);
    const stored = await store.save(message, accountId, now(), fits && replays.address.take(address, bytes) && replays.all.take('all', bytes));
    if (stored === 'full') return reply.code(503).send({ error: 'feedback-full' });
    if (stored === 'no-account') throw new AuthError(401, 'unauthorized');
    return stored satisfies FeedbackReply;
  });
}
