import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ACHIEVEMENT_CLAIM_BODY_LIMIT, ROUTES, isAchievementClaimRequest, type AchievementClaimReply } from '@wobble/shared';
import type { AppDeps } from '../app';
import { authenticate } from '../http/auth';
import type { Claim } from '../achievement-claims';
import { AuthBudgets } from '../http/auth-budgets';

const MINUTE = 60_000, HOUR = 3_600_000;
/** Claims per account: every tier of the catalogue claimed at once fits (one claim per tier), a script does not. Tests lower them. */
export interface ClaimLimits { claimsPerMinute: number; claimsPerHour: number }
export const DEFAULT_CLAIM_LIMITS: ClaimLimits = { claimsPerMinute: 120, claimsPerHour: 600 };
const BUDGET_BUCKETS = 100_000;

const replyOf = (c: Claim): AchievementClaimReply => ({ requestId: c.requestId, profileId: c.profileId, id: c.id, tier: c.tier, gold: c.gold });

/**
 * The achievement claim command (#1409): one tier booked in the shadow ledger with the shared table's gold. Registered with the
 * match routes only (`MATCH_VERIFY=1`): the ledger is dark without them.
 */
export function achievementRoutes(app: FastifyInstance, deps: AppDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const limits: ClaimLimits = { ...DEFAULT_CLAIM_LIMITS, ...cfg.claims };
  const now = cfg.now ?? deps.auth?.now ?? Date.now;
  const budgets = new AuthBudgets(BUDGET_BUCKETS);
  const store = deps.store.achievements;

  app.post(ROUTES.achievementClaim.path, { bodyLimit: ACHIEVEMENT_CLAIM_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const id = proof.accountId;
    if (!budgets.take([[`a:c:m:${id}`, limits.claimsPerMinute, MINUTE], [`a:c:h:${id}`, limits.claimsPerHour, HOUR]], now())) {
      return reply.code(429).header('Retry-After', '60').send({ error: 'rate-limit' });
    }
    if (!isAchievementClaimRequest(req.body)) return reply.code(400).send({ error: 'invalid-claim' });
    const res = await store.claim(proof, device, { ...req.body, at: now() });
    switch (res.kind) {
      case 'ok': return reply.code(200).send(replyOf(res.claim));
      case 'unknown-profile': case 'unknown-tier': case 'unpaid': return reply.code(400).send({ error: res.kind });
      case 'unreached': case 'claimed': case 'request-reused': return reply.code(409).send({ error: res.kind });
    }
  });
}
