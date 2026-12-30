import type { FastifyInstance } from 'fastify';
import { FEEDBACK_BODY_BYTES, REPLAY_BODY_BYTES, FEEDBACK_ROUTES, type FeedbackReply, type FeedbackState } from '@wobble/shared/protocol';
import { clientKey, registrationNetworkKey } from '../client-ip';
import { replaySize, type FeedbackStore } from '../feedback-store';
import { createFixedWindow, type WindowLimits } from '../fixed-window';
import { createHourlyTotal } from '../hourly-total';
import { AuthError, cookieSecret } from '../http/auth';

export const FEEDBACK_PER_MINUTE = 6, FEEDBACK_PER_HOUR = 40;
const TOTAL = { total: 600, repeats: 400 }, HOUR_MS = 60 * 60 * 1000;
/** Messages a day: of one network, so that no single place can fill the store within its 180 days, and of all. */
export const FEEDBACK_PER_DAY = { network: 200, all: 2000 };
/** Bytes of replays a day: of one address, of its network and of all. Without the last, a flood could push every older replay out of the store. */
export const FEEDBACK_REPLAY_BYTES_PER_DAY = { address: 4 * 1024 * 1024, network: 8 * 1024 * 1024, all: 40 * 1024 * 1024 };

/**
 * `GET /feedback` and `POST /feedback` (#3096): public, no device. A message with the account needs the login; one without must
 * carry neither a login nor a device key, so a client that sends one by mistake is refused and not believed. Limits live in memory
 * only: an address is never stored, logged or kept next to a message.
 */
export function feedbackRoutes(app: FastifyInstance, store: FeedbackStore, options: { on: boolean; cloudReady: () => boolean; perMinute?: number }): void {
  const now = app.now;
  app.get(FEEDBACK_ROUTES.feedback.path, (_req, reply) => reply.header('Cache-Control', 'no-store').send({ on: options.on } satisfies FeedbackState));
  const hourly = createFixedWindow(now, HOUR_MS, { messages: FEEDBACK_PER_HOUR, bytes: Infinity }, false), total = createHourlyTotal(now, TOTAL);
  const day = (limits: Partial<WindowLimits>) => createFixedWindow(now, 24 * HOUR_MS, { messages: Infinity, bytes: Infinity, ...limits }, false);
  const daily = { network: day({ messages: FEEDBACK_PER_DAY.network }), all: day({ messages: FEEDBACK_PER_DAY.all }) };
  const replays = { address: day({ bytes: FEEDBACK_REPLAY_BYTES_PER_DAY.address }), network: day({ bytes: FEEDBACK_REPLAY_BYTES_PER_DAY.network }), all: day({ bytes: FEEDBACK_REPLAY_BYTES_PER_DAY.all }) };
  const sweep = setInterval(() => { hourly.prune(); daily.network.prune(); replays.address.prune(); replays.network.prune(); }, HOUR_MS);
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
    const accountId = message.account ? (await app.accountGuard.requireSession(req)).accountId : null, address = clientKey(req.ip), network = registrationNetworkKey(req.ip);
    // The limits of the sender come first: what they refuse must not count for everybody.
    if (!hourly.take(address, 0) || !daily.network.take(network, 0) || !total(network) || !daily.all.take('all', 0)) return reply.code(429).header('retry-after', '3600').send({ error: 'rate-limited' });
    const { bytes, fits } = replaySize(message);
    const keepReplay = fits && replays.address.take(address, bytes) && replays.network.take(network, bytes) && replays.all.take('all', bytes);
    // Without an account only the full hour: the exact time could be matched with the log lines of a signed-in player.
    const stored = await store.save(message, accountId, message.account ? now() : now() - now() % HOUR_MS, keepReplay);
    if (stored === 'full') return reply.code(503).send({ error: 'feedback-full' });
    if (stored === 'no-account') throw new AuthError(401, 'unauthorized');
    return stored satisfies FeedbackReply;
  });
}
