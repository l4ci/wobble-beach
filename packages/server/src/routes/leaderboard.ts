import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, isBoardCountry, type LeaderboardMe, type LeaderboardReply, type LeaderboardRow, type RankedMode } from '@wobble/shared';
import type { DepsOf } from '../app';
import { authenticate, bearer, cookieSecret } from '../http/auth';
import { clientKey } from '../client-ip';
import { leaderboardReader, type LeaderboardReader } from '../leaderboard';

/** Reads without an account per client address and minute (#2322). */
export const LEADERBOARD_GUEST_PER_MINUTE = 60;

/** Field by field: no e-mail, account id or profile id can reach the reply, whatever a store row carries; the public id (#2325) and the look of a listed row without its ball (#2936) may. */
const row = (r: LeaderboardRow): LeaderboardRow => ({ rank: r.rank, name: r.name, country: r.country, rating: r.rating, games: r.games, provisional: r.provisional, you: r.you, ...(r.publicId === undefined ? {} : { publicId: r.publicId }), ...(r.look ? { look: { skin: r.look.skin, parts: [...r.look.parts], color: r.look.color } } : {}) });
const mine = (m: LeaderboardMe): LeaderboardMe => {
  switch (m.state) {
    case 'listed': return { state: 'listed', row: row(m.row) };
    case 'unrated': return { state: 'unrated' };
    case 'guest': return { state: 'guest' };
    case 'inactive': return { state: 'inactive', rating: m.rating, games: m.games, provisional: m.provisional, hidden: m.hidden };
    default: return { state: m.state, rating: m.rating, games: m.games, provisional: m.provisional };
  }
};
const wire = (read: LeaderboardReply): LeaderboardReply => ({
  top: read.top.map(row), me: mine(read.me), asOf: read.asOf, activeDays: read.activeDays,
  regional: read.regional.map(b => ({ scope: b.scope, region: b.region, top: b.top.map(row), me: mine(b.me) })),
});
/**
 * The board of the asked `?mode=` (#2926; anything but `turbo` is Classic) with the own position in both modes. Switched off: the
 * Classic board, whatever was asked, in the shape from before the modes.
 */
async function inMode(query: unknown, turboOn: boolean, read: (mode: RankedMode) => Promise<LeaderboardReply>, dress: LeaderboardReader['dress'], bodies?: WeakMap<LeaderboardReply, string>): Promise<LeaderboardReply | string> {
  const classic = await read('classic'), turbo = turboOn ? await read('turbo') : null;
  const mode: RankedMode = turbo && (query as { mode?: unknown } | undefined)?.mode === 'turbo' ? 'turbo' : 'classic';
  const dressed = await dress(mode === 'turbo' ? turbo! : classic, mode);
  const kept = bodies?.get(dressed);
  if (kept !== undefined) return kept;
  const answer = turbo ? { ...wire(dressed), mode, modes: { classic: mine(classic.me), turbo: mine(turbo.me) } } : wire(dressed);
  if (!bodies) return answer;
  const body = JSON.stringify(answer);
  bodies.set(dressed, body);
  return body;
}
/** The guest's `?country=`: a board country other than `XX`, else none (Global only). */
const guestCountry = (query: unknown): string | null => {
  const c = (query as { country?: unknown } | undefined)?.country;
  return isBoardCountry(c) && c !== 'XX' ? c : null;
};

/**
 * The ranked board (#1333): top 100 and the caller's own position. Signed-in through the same `authenticate` as
 * `/account/board-entry`, and the same error bodies (surface `board`). `no-store`: `me` differs per caller. `rateLimit: false`
 * like the other account reads (rating, board entry): a board read must not spend the device's sync budget. The bound is the
 * reader instead (#1411): one ranking serves every caller for 30 s, so repeated reads cost a primary-key read of the caller's own
 * state each, never another scan of the board.
 *
 * Without an account (#2322): a request with neither a bearer nor a session cookie reads the public board (`guestReply`), with the
 * regional boards of `?country=`. It reads nothing per caller: the reader keeps one guest reply per country for each ranking, and a
 * guest spends `LEADERBOARD_GUEST_PER_MINUTE` reads a minute per address (429 with `Retry-After` beyond). A request that carries
 * either credential stays the signed-in read and its 401.
 */
export function leaderboardRoutes(app: FastifyInstance, deps: DepsOf<'leaderboard' | 'rankedTurbo' | 'hashSecret', 'accounts' | 'leaderboard' | 'publicProfiles'>, deviceOf: (req: FastifyRequest) => Promise<string | null>): LeaderboardReader {
  const board = leaderboardReader(deps.store.leaderboard, undefined, deps.leaderboard, deps.store.publicProfiles);
  const guestBudget = app.createRateLimit({ max: LEADERBOARD_GUEST_PER_MINUTE, timeWindow: '1 minute', keyGenerator: req => `leaderboard-guest:${clientKey(req.ip)}` });
  /** The answer for guests is kept, as text, with the reply the reader keeps. */
  const guestBodies = new WeakMap<LeaderboardReply, string>();
  app.get(ROUTES.leaderboard.path, { config: { rateLimit: false, surface: 'board' as const } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (bearer(req) === null && cookieSecret(req) === undefined) {
      const budget = await guestBudget(req);
      if (!budget.isAllowed && budget.isExceeded) return reply.code(429).header('Retry-After', budget.ttlInSeconds).send({ error: 'rate-limited' });
      const now = app.now(), country = guestCountry(req.query);
      reply.type('application/json; charset=utf-8');
      return inMode(req.query, deps.rankedTurbo === true, mode => board.readGuest(now, country, mode), board.dress, guestBodies);
    }
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    return inMode(req.query, deps.rankedTurbo === true, mode => board.read(proof, device, mode), board.dress);
  });
  return board;
}
