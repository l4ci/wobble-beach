import type { AdminPlaytestNumbers } from '@wobble/shared';
import { PLAYTEST_VOTE_MOVES, ROUTES, type PlaytestSet } from '@wobble/shared/protocol';
import { isMovesRules } from '@wobble/shared/match';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createFixedWindow } from '../fixed-window';
import { AuthError } from '../http/auth';
import type { PlaytestNumbers, PlaytestSetStore } from '../playtest-sets';
import { summarizePlaytest, votesOnSet } from '../playtest-summary';
import type { AdminPlaytestSource } from './admin';

export const NUMBER_CHANGES_PER_HOUR = 30;
const HOUR_MS = 60 * 60 * 1000;
/** Every field, in its range and on its step. */
const isNumbers = (v: PlaytestNumbers): boolean => isMovesRules(v);

/** The numbers of the playtest moves (#3065): an admin reads and changes them. The guard checks origin and token of the change. */
export function adminPlaytestNumbersRoutes(app: FastifyInstance, sets: PlaytestSetStore, playtest: Pick<AdminPlaytestSource, 'store' | 'setMatches'>): void {
  const changes = createFixedWindow(() => app.now(), HOUR_MS, { messages: NUMBER_CHANGES_PER_HOUR, bytes: Infinity }, false);
  const admin = async (req: FastifyRequest): Promise<string> => {
    const session = await app.accountGuard.requireSession(req);
    if (!session.isAdmin) throw new AuthError(403, 'forbidden');
    return session.accountId;
  };
  const overview = async (active: PlaytestSet): Promise<AdminPlaytestNumbers> => {
    const [log, votes, matches] = await Promise.all([sets.log(), playtest.store.all(), playtest.setMatches()]);
    const known = new Set([active.no, ...votes.map(v => v.set ?? null), ...matches.map(m => m.set)]);
    return {
      asOf: new Date(app.now()).toISOString(), active, log: log.map(l => ({ ...l, at: new Date(l.at).toISOString() })),
      sets: [...known].sort((a, b) => (b ?? 0) - (a ?? 0)).map(set => {
        const m = matches.find(x => x.set === set), s = summarizePlaytest(votesOnSet(votes, set ?? undefined), { bot: m?.bot ?? 0, online: m?.online ?? 0 });
        return { set, players: s.players, moves: Object.fromEntries(PLAYTEST_VOTE_MOVES.map(k => [k, s.moves[k].all])) as AdminPlaytestNumbers['sets'][number]['moves'], matches: s.matches };
      }),
    };
  };
  app.get(ROUTES.adminPlaytestNumbers.path, { config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    await admin(req);
    try { return await overview(await sets.active()); } catch { return reply.code(503).send({ error: 'playtest-unavailable' }); }
  });
  app.put(ROUTES.adminPlaytestNumbersWrite.path, { bodyLimit: 2048, config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const accountId = await admin(req);
    if (!ROUTES.adminPlaytestNumbersWrite.req(req.body) || !isNumbers(req.body.numbers)) return reply.code(400).send({ error: 'invalid-numbers' });
    if (!changes.take(accountId, 0)) return reply.code(429).header('retry-after', '3600').send({ error: 'rate-limited' });
    try {
      const set = await sets.save(req.body.numbers, req.body.from, accountId, app.now());
      return set ? await overview(set) : reply.code(409).send({ error: 'numbers-changed' });
    } catch { return reply.code(503).send({ error: 'playtest-unavailable' }); }
  });
}
