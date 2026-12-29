import { ADMIN_BOT_MIN_MATCHES, ROUTES, type AdminPlaytest, type AdminStats } from '@wobble/shared';
import { ADMIN_PLAYTEST_COMMENTS, PLAYTEST_DEVICES, PLAYTEST_MATCHES, PLAYTEST_VOTE_MOVES } from '@wobble/shared/protocol';
import type { FastifyInstance } from 'fastify';
import type { DepsOf } from '../app';
import { parseAdminAccountCursor } from '../admin-accounts';
import { AuthError } from '../http/auth';
import type { PlaytestSetMatches } from '../playtest-sets';
import type { PlaytestStore } from '../playtest-store';
import { summarizePlaytest, votesOnSet, type PlaytestSummary } from '../playtest-summary';
import { growthDays, withRegistrations } from '../admin-store';

/** What the admin screen reads about the playtest (#2982). `votesOn`: the server takes votes now. */
export interface AdminPlaytestSource { store: Pick<PlaytestStore, 'all'>; matches(): Promise<PlaytestSummary['matches']>; /** The same matches per set of numbers (#3065). */ setMatches(): Promise<PlaytestSetMatches[]>; votesOn: boolean }

/** Every read uses the same live account guard and budget as /account. */
export function adminRoutes(app: FastifyInstance, deps: DepsOf<'auth', 'admin'>, roomStats: (now: number) => Promise<NonNullable<AdminStats['rooms']>>, trackingStats: (now: number) => Promise<NonNullable<AdminStats['tracking']>>, playtest: AdminPlaytestSource): void {
  app.get<{ Querystring: { cursor?: string } }>(ROUTES.adminAccounts.path, { config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await app.accountGuard.requireSession(req);
    if (!session.isAdmin) throw new AuthError(403, 'forbidden');
    const raw = req.query.cursor;
    const cursor = typeof raw === 'string' ? parseAdminAccountCursor(raw) : null;
    if (raw !== undefined && !cursor) return reply.code(400).send({ error: 'invalid-cursor' });
    try {
      const page = await deps.auth!.store.accountsPage(cursor);
      return { asOf: new Date(app.now()).toISOString(), ...page };
    } catch {
      return reply.code(503).send({ error: 'accounts-unavailable' });
    }
  });
  app.get<{ Querystring: Record<string, unknown> }>(ROUTES.adminPlaytest.path, { config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await app.accountGuard.requireSession(req);
    if (!session.isAdmin) throw new AuthError(403, 'forbidden');
    const { controls, match, cursor, set } = req.query;
    if ((controls !== undefined && !(PLAYTEST_DEVICES as readonly unknown[]).includes(controls)) || (match !== undefined && !(PLAYTEST_MATCHES as readonly unknown[]).includes(match))
      || (set !== undefined && (typeof set !== 'string' || !/^\d{1,9}$/.test(set)))
      || (cursor !== undefined && (typeof cursor !== 'string' || !/^\d{1,15}-\d{1,6}$/.test(cursor)))) return reply.code(400).send({ error: 'invalid-query' });
    try {
      // `set=0`: version 1 of the moves, from before the sets (#3065).
      const no = Number(set) || null;
      const [all, matches] = await Promise.all([playtest.store.all(), set === undefined ? playtest.matches() : playtest.setMatches().then(of => { const m = of.find(x => x.set === no); return { bot: m?.bot ?? 0, online: m?.online ?? 0 }; })]);
      const rows = set === undefined ? all : votesOnSet(all, no ?? undefined);
      // The same count as the report command, over the asked part of the votes.
      const asked = rows.filter(r => (controls === undefined || r.device === controls) && (match === undefined || r.mode === match));
      const { players, moves } = summarizePlaytest(asked, matches);
      // The cursor is the time of the last shown comment and how many of exactly that time were shown. A position in the list would move with every new or deleted vote.
      const [time, shown] = cursor === undefined ? [Infinity, 0] : cursor.split('-').map(Number) as [number, number];
      let skip = shown;
      const left = asked.filter(r => r.comment.trim() && (r.at < time || (r.at === time && skip-- <= 0))), page = left.slice(0, ADMIN_PLAYTEST_COMMENTS), last = page.at(-1)?.at;
      return {
        asOf: new Date(app.now()).toISOString(), votesOn: playtest.votesOn, players, matches,
        moves: Object.fromEntries(PLAYTEST_VOTE_MOVES.map(m => [m, moves[m].all])) as AdminPlaytest['moves'],
        comments: summarizePlaytest(page, matches).comments,
        nextCursor: left.length > page.length ? `${last}-${page.filter(r => r.at === last).length + (last === time ? shown : 0)}` : null,
      } satisfies AdminPlaytest;
    } catch {
      return reply.code(503).send({ error: 'playtest-unavailable' });
    }
  });
  app.get(ROUTES.adminStats.path, { config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await app.accountGuard.requireSession(req);
    if (!session.isAdmin) throw new AuthError(403, 'forbidden');
    const now = app.now();
    try {
      const [accounts, rest, rooms, tracking, newAccounts, newDevices, botDays] = await Promise.all([deps.auth!.store.stats(now), deps.store.admin.stats(now), roomStats(now), trackingStats(now).catch(() => ({ coverage: 'unavailable' as const })), deps.auth!.store.accountsPerDay(now), deps.store.admin.devicesPerDay(now), deps.store.admin.botMatchesPerDay(now).catch(() => undefined)]);
      const growth = { window: 'utc-days' as const, days: growthDays(now, newAccounts, newDevices) };
      const result: AdminStats = { asOf: new Date(now).toISOString(), accounts, ...rest, rooms, tracking: withRegistrations(tracking, accounts, newAccounts), growth, ...(botDays === undefined ? {} : { bots: { window: 'utc-days' as const, minMatches: ADMIN_BOT_MIN_MATCHES, days: botDays } }) };
      return result;
    } catch {
      return reply.code(503).send({ error: 'stats-unavailable' });
    }
  });
}
