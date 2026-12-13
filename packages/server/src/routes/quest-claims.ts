import type { FastifyInstance, FastifyRequest } from 'fastify';
import { QUEST_CLAIM_BODY_LIMIT, ROUTES, isQuestClaimRequest, type QuestClaimReply } from '@wobble/shared';
import type { DepsOf } from '../app';
import type { QuestClaim } from '../quest-ledger';
import { commandAdmission } from '../http/command-admission';
import { DEFAULT_CLAIM_LIMITS, type ClaimLimits } from './achievements';

const replyOf = (c: QuestClaim): QuestClaimReply => ({ requestId: c.requestId, profileId: c.profileId, questId: c.questId, gold: c.gold });

/**
 * The quest claim command (#1408 AC-5): the gold of one finished quest booked in the shadow ledger, as the achievement claim
 * (#1409) books a tier, with the same budgets (own buckets) and the same answers. Registered with the match routes only
 * (`MATCH_VERIFY=1`): the ledger is dark without them.
 */
export function questClaimRoutes(app: FastifyInstance, deps: DepsOf<'matches' | 'hashSecret', 'accounts' | 'quests'>, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const limits: ClaimLimits = { ...DEFAULT_CLAIM_LIMITS, ...cfg.claims };
  const now = app.now;
  const admit = commandAdmission(app, deps, deviceOf);
  const budget = { family: 'q:c', perMinute: limits.claimsPerMinute, perHour: limits.claimsPerHour };
  const store = deps.store.quests;

  app.post(ROUTES.questClaim.path, { bodyLimit: QUEST_CLAIM_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    const { proof, device } = await admit(req, reply, budget);
    if (!isQuestClaimRequest(req.body)) return reply.code(400).send({ error: 'invalid-claim' });
    const res = await store.claim(proof, device, { ...req.body, at: now() });
    switch (res.kind) {
      case 'ok': return reply.code(200).send(replyOf(res.claim));
      case 'unknown-profile': case 'unknown-quest': return reply.code(400).send({ error: res.kind });
      case 'unfinished': case 'claimed': case 'request-reused': return reply.code(409).send({ error: res.kind });
    }
  });
}
