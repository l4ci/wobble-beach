import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ADMIN_FEEDBACK_PAGE, FEEDBACK_CURSOR, FEEDBACK_KINDS, isFeedbackId, FEEDBACK_ROUTES, type AdminFeedbackMessages, type AdminFeedbackRatings, type FeedbackKind } from '@wobble/shared/protocol';
import type { FeedbackStore } from '../feedback-store';
import { AuthError } from '../http/auth';

/** What players sent (#3096), for admins only: the ratings, the messages and the replay of a bug report. */
export function adminFeedbackRoutes(app: FastifyInstance, store: Pick<FeedbackStore, 'ratings' | 'page' | 'replay'>, on: boolean): void {
  const admin = async (req: FastifyRequest, reply: FastifyReply): Promise<string> => {
    reply.header('Cache-Control', 'no-store');
    if (!(await app.accountGuard.requireSession(req)).isAdmin) throw new AuthError(403, 'forbidden');
    return new Date(app.now()).toISOString();
  };
  const options = { config: { rateLimit: false as const, quietErrors: true } };
  app.get(FEEDBACK_ROUTES.adminFeedbackRatings.path, options, async (req, reply) => {
    const asOf = await admin(req, reply);
    return { asOf, on, ...await store.ratings() } satisfies AdminFeedbackRatings;
  });
  app.get<{ Querystring: Record<string, unknown> }>(FEEDBACK_ROUTES.adminFeedbackMessages.path, options, async (req, reply) => {
    const asOf = await admin(req, reply), { kind, cursor } = req.query;
    const from = typeof cursor === 'string' ? FEEDBACK_CURSOR.exec(cursor) : null;
    if (!(FEEDBACK_KINDS as readonly unknown[]).includes(kind) || (cursor !== undefined && !from)) return reply.code(400).send({ error: 'invalid-query' });
    // One more than a page says whether another page follows.
    const rows = await store.page(kind as FeedbackKind, from && { at: Number(from[1]), id: from[2]! }, ADMIN_FEEDBACK_PAGE + 1), page = rows.slice(0, ADMIN_FEEDBACK_PAGE), last = page.at(-1);
    return { asOf, kind: kind as FeedbackKind, messages: page.map(r => ({ ...r, at: new Date(r.at).toISOString() })), nextCursor: rows.length > page.length && last ? `${last.at}_${last.id}` : null } satisfies AdminFeedbackMessages;
  });
  app.get<{ Params: { id: string } }>(FEEDBACK_ROUTES.adminFeedbackReplay.path, options, async (req, reply) => {
    await admin(req, reply);
    const row = isFeedbackId(req.params.id) ? await store.replay(req.params.id) : null;
    return row ? reply.send(row.body) : reply.code(404).send({ error: 'not-found' });
  });
}
