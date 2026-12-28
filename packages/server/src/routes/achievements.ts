import { ACH_TIERS, achReported } from '@wobble/shared/match';
import { checkedCounts, reachedTier } from '../achievement-progress';
import { economyLive } from '../economy-cutover';
import { clientKey } from '../client-ip';
import { ECONOMY_READS_PER_MINUTE, ECONOMY_RATE_WINDOW } from '../config';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ACHIEVEMENT_CLAIM_BODY_LIMIT, ROUTES, isAchievementClaimRequest, type AchievementClaimReply } from '@wobble/shared';
import type { DepsOf } from '../app';
import { authenticate } from '../http/auth';
import { claimedTiers, reportedTiers, type Claim } from '../achievement-claims';
import { commandAdmission } from '../http/command-admission';

/** Claims per account: every tier of the catalogue claimed at once fits (one claim per tier), a script does not. Tests lower them. */
export interface ClaimLimits { claimsPerMinute: number; claimsPerHour: number }
export const DEFAULT_CLAIM_LIMITS: ClaimLimits = { claimsPerMinute: 120, claimsPerHour: 600 };

const replyOf = (c: Claim): AchievementClaimReply => ({ requestId: c.requestId, profileId: c.profileId, id: c.id, tier: c.tier, gold: c.gold });

/**
 * The achievement claim command (#1409): one tier booked in the shadow ledger with the shared table's gold. Registered with the
 * match routes only (`MATCH_VERIFY=1`): the ledger is dark without them.
 */
export function achievementRoutes(app: FastifyInstance, deps: DepsOf<'matches' | 'hashSecret', 'accounts' | 'achievements' | 'matches' | 'economy' | 'cutover' | 'ledger'>, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const limits: ClaimLimits = { ...DEFAULT_CLAIM_LIMITS, ...cfg.claims };
  const now = app.now;
  const admit = commandAdmission(app, deps, deviceOf);
  const budget = { family: 'a:c', perMinute: limits.claimsPerMinute, perHour: limits.claimsPerHour };
  const store = deps.store.achievements;

  // Read-only eligibility from server progress and current-epoch ownership, never uploaded client progress.
  // Inventory-based claims read all purchase rows instead; ownership can differ across epochs.
  app.get<{ Params: { profileId: string } }>(ROUTES.achievementRewards.path, {
    config: { surface: 'matches', rateLimit: { max: ECONOMY_READS_PER_MINUTE, timeWindow: ECONOMY_RATE_WINDOW, keyGenerator: req => `achievement-rewards:ip:${clientKey(req.ip)}` } },
  }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const { profileId } = req.params;
    if (!(await deps.store.matches.ownsProfile(proof, device, profileId))) return reply.code(404).send({ error: 'unknown-profile' });
    if (!(await economyLive(deps))) return { live: false };
    const { row, found, claims } = await store.facts(proof.accountId, profileId);
    const { owned } = await deps.store.ledger.profileEconomy(proof.accountId, profileId);
    const tiers = Object.fromEntries(ACH_TIERS.map(a => [a.id, achReported(a.id) ? claims.kept[a.id] ?? 0 : reachedTier(row, owned, a.id, found)]));
    // A client from before #2937 knows only these two maps and holds the amounts of then: of the reported achievements they carry only the tiers that still pay those (`claims.kept`).
    const payableTiers = Object.fromEntries(ACH_TIERS.map(a => [a.id, achReported(a.id) ? tiers[a.id]! : a.thresholds.length]));
    return { live: true, tiers, payableTiers, reported: reportedTiers(claims), counts: checkedCounts(row, found), claimed: claimedTiers(claims) };
  });

  app.post(ROUTES.achievementClaim.path, { bodyLimit: ACHIEVEMENT_CLAIM_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    const { proof, device } = await admit(req, reply, budget);
    if (!isAchievementClaimRequest(req.body)) return reply.code(400).send({ error: 'invalid-claim' });
    const res = await store.claim(proof, device, { ...req.body, at: now() });
    switch (res.kind) {
      case 'ok': return reply.code(200).send(replyOf(res.claim));
      case 'unknown-profile': case 'unknown-tier': case 'unpaid': return reply.code(400).send({ error: res.kind });
      case 'unreached': case 'claimed': case 'request-reused': return reply.code(409).send({ error: res.kind });
    }
  });
}
