import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, type EconomyReply } from '@wobble/shared';
import type { AppDeps } from '../app';
import { authenticate } from '../http/auth';
import type { LedgerEntry } from '../ledger';

/** The live view of one profile, from its ledger rows alone (one read, so gold, items and revision always agree). */
export function economyOf(entries: readonly LedgerEntry[], profileId: string): EconomyReply {
  let gold = 0, xp = 0, revision = 0;
  const owned: string[] = [];
  for (const e of entries) {
    if (e.profileId !== profileId) continue;
    gold += e.gold; xp += e.xp; revision++;
    if (e.source === 'purchase' && e.itemId !== undefined && !owned.includes(e.itemId)) owned.push(e.itemId);
  }
  return { live: true, gold, xp, owned, revision };
}

/**
 * The economy read (#1346 T3): one profile of the signed-in account. Registered with the match routes (`MATCH_VERIFY=1`),
 * because the ledger is dark without them. Until the server env `ECONOMY_LIVE=1` it answers `{ live: false }` and nothing
 * else (decision Q8/D10): the shadow numbers never leave the server. A profile the account does not hold is 404 either way.
 * `rateLimit: false` like the rating read: a read must not spend the device's sync budget.
 */
export function economyRoutes(app: FastifyInstance, deps: AppDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const live = cfg.economyLive === true;
  app.get<{ Params: { profileId: string } }>(ROUTES.accountEconomy.path, { config: { rateLimit: false, surface: 'matches' } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const profileId = req.params.profileId;
    if (!(await deps.store.matches.ownsProfile(proof, device, profileId))) return reply.code(404).send({ error: 'unknown-profile' });
    if (!live) return { live: false } satisfies EconomyReply;
    return economyOf(await deps.store.ledger.entries(proof.accountId), profileId);
  });
}
