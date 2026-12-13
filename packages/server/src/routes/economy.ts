import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, type EconomyReply } from '@wobble/shared';
import type { DepsOf } from '../app';
import { authenticate } from '../http/auth';
import { clientKey } from '../client-ip';
import { ECONOMY_RATE_WINDOW, ECONOMY_READS_PER_MINUTE } from '../config';
import { economyLive } from '../economy-cutover';

/**
 * The economy read (#1346 T3): one profile of the signed-in account. Registered with the match routes (`MATCH_VERIFY=1`),
 * because the ledger is dark without them. Until the economy is live (`economyLive`: the server env `ECONOMY_LIVE=1` AND an open
 * cutover epoch, #1347 T1) it answers `{ live: false }` and nothing else (decision Q8/D10): the shadow numbers never leave the
 * server. Live, it answers the profile's opening plus its rows after the epoch's boundary. A profile the account does not hold is 404 either way.
 * Its own budget per address (`ECONOMY_READS_PER_MINUTE`), apart from the device's sync budget; above it 429, and the client
 * keeps the numbers it has. When live it reads the one profile's rows in a single bounded read, never the account's whole ledger.
 */
export function economyRoutes(app: FastifyInstance, deps: DepsOf<'matches' | 'hashSecret', 'accounts' | 'matches' | 'economy' | 'cutover' | 'ledger' | 'quests'>, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  if (!deps.matches?.enabled) return;
  app.get<{ Params: { profileId: string } }>(ROUTES.accountEconomy.path, {
    config: { surface: 'matches', rateLimit: { max: ECONOMY_READS_PER_MINUTE, timeWindow: ECONOMY_RATE_WINDOW, keyGenerator: req => `economy:ip:${clientKey(req.ip)}` } },
  }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const profileId = req.params.profileId;
    if (!(await deps.store.matches.ownsProfile(proof, device, profileId))) return reply.code(404).send({ error: 'unknown-profile' });
    return economyReply(deps, proof.accountId, profileId);
  });
}

/**
 * The reply of the economy read for a profile the account holds: `{ live: false }` unless live (env set AND an open epoch). Live,
 * it also carries the profile's server quest state as stored (#1549): the client shows it, so the progress the player sees is the
 * progress a claim is judged on. The read draws nothing: a period the server has not drawn yet stays as stored.
 */
export async function economyReply(deps: DepsOf<never, 'economy' | 'cutover' | 'ledger' | 'quests'>, accountId: string, profileId: string): Promise<EconomyReply> {
  if (!(await economyLive(deps))) return { live: false };
  const [economy, quests] = await Promise.all([deps.store.ledger.profileEconomy(accountId, profileId), deps.store.quests.state(accountId, profileId)]);
  return { live: true, ...economy, quests: quests as unknown as Record<string, unknown> | null };
}
