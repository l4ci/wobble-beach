import type { FastifyInstance, FastifyRequest } from 'fastify';
import { QUEST_CLAIM_BODY_LIMIT, ROUTES, isQuestClaimRequest, type QuestClaimReply } from '@wobble/shared';
import type { AppDeps } from '../app';
import { authenticate } from '../http/auth';
import type { QuestClaim } from '../quest-ledger';
import { AuthBudgets } from '../http/auth-budgets';
import { DEFAULT_CLAIM_LIMITS, type ClaimLimits } from './achievements';

const MINUTE = 60_000, HOUR = 3_600_000;
const BUDGET_BUCKETS = 100_000;

const replyOf = (c: QuestClaim): QuestClaimReply => ({ requestId: c.requestId, profileId: c.profileId, questId: c.questId, gold: c.gold });

/**
 * The quest claim command (#1408 AC-5): the gold of one finished quest booked in the shadow ledger, as the achievement claim
 * (#1409) books a tier, with the same budgets (own buckets) and the same answers. Registered with the match routes only
 * (`MATCH_VERIFY=1`): the ledger is dark without them.
 */
export function questClaimRoutes(app: FastifyInstance, deps: AppDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const limits: ClaimLimits = { ...DEFAULT_CLAIM_LIMITS, ...cfg.claims };
  const now = cfg.now ?? deps.auth?.now ?? Date.now;
  const budgets = new AuthBudgets(BUDGET_BUCKETS);
  const store = deps.store.quests;

  app.post(ROUTES.questClaim.path, { bodyLimit: QUEST_CLAIM_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const id = proof.accountId;
    if (!budgets.take([[`q:c:m:${id}`, limits.claimsPerMinute, MINUTE], [`q:c:h:${id}`, limits.claimsPerHour, HOUR]], now())) {
      return reply.code(429).header('Retry-After', '60').send({ error: 'rate-limit' });
    }
    if (!isQuestClaimRequest(req.body)) return reply.code(400).send({ error: 'invalid-claim' });
    const res = await store.claim(proof, device, { ...req.body, at: now() });
    switch (res.kind) {
      case 'ok': return reply.code(200).send(replyOf(res.claim));
      case 'unknown-profile': case 'unknown-quest': return reply.code(400).send({ error: res.kind });
      case 'unfinished': case 'claimed': case 'request-reused': return reply.code(409).send({ error: res.kind });
    }
  });
}
