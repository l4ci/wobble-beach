import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, type LeaderboardMe, type LeaderboardReply, type LeaderboardRow } from '@wobble/shared';
import type { AppDeps } from '../app';
import { authenticate } from '../http/auth';
import { leaderboardReader } from '../leaderboard';

/** Field by field: no e-mail, account id or profile id can reach the reply, whatever a store row carries. */
const row = (r: LeaderboardRow): LeaderboardRow => ({ rank: r.rank, name: r.name, country: r.country, rating: r.rating, games: r.games, provisional: r.provisional, you: r.you });
const mine = (m: LeaderboardMe): LeaderboardMe => {
  switch (m.state) {
    case 'listed': return { state: 'listed', row: row(m.row) };
    case 'unrated': return { state: 'unrated' };
    case 'inactive': return { state: 'inactive', rating: m.rating, games: m.games, provisional: m.provisional, hidden: m.hidden };
    default: return { state: m.state, rating: m.rating, games: m.games, provisional: m.provisional };
  }
};

/**
 * The ranked board (#1333): top 100 and the caller's own position. Signed-in only, through the same `authenticate` as
 * `/account/board-entry`, and the same error bodies (surface `board`). `no-store`: `me` differs per caller. `rateLimit: false`
 * like the other account reads (rating, board entry): a board read must not spend the device's sync budget. The bound is the
 * reader instead (#1411): one ranking serves every caller for 30 s, so repeated reads cost a primary-key read of the caller's own
 * state each, never another scan of the board.
 */
export function leaderboardRoutes(app: FastifyInstance, deps: AppDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const board = leaderboardReader(deps.store.leaderboard, undefined, deps.leaderboard);
  app.get(ROUTES.leaderboard.path, { config: { rateLimit: false, surface: 'board' as const } }, async (req, reply): Promise<LeaderboardReply> => {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const read = await board.read(proof, device);
    return {
      top: read.top.map(row), me: mine(read.me), asOf: read.asOf, activeDays: read.activeDays,
      regional: read.regional.map(b => ({ scope: b.scope, region: b.region, top: b.top.map(row), me: mine(b.me) })),
    };
  });
}
