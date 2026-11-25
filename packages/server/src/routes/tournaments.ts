import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, isTournamentRegistration, type TournamentRegistrationReply } from '@wobble/shared';
import type { AppDeps } from '../app';
import { authenticate } from '../http/auth';
import { AuthBudgets } from './accounts';

const MINUTE = 60_000, HOUR = 3_600_000;
/** Registrations per account: a bracket per profile and a retry fit, a script does not. Tests lower them. */
export interface TournamentLimits { registrationsPerMinute: number; registrationsPerHour: number }
export const DEFAULT_TOURNAMENT_LIMITS: TournamentLimits = { registrationsPerMinute: 30, registrationsPerHour: 300 };
const BUDGET_BUCKETS = 100_000;
/** Bytes of a registration: 32 matches of a 64-character ticket id and the profile id come to about 3 KB. */
export const TOURNAMENT_BODY_LIMIT = 8192;

/**
 * The tournament podium command (#1346 T6): the winner of a local tournament registers the matches it played and the server books
 * the podium gold in the shadow ledger, once per bracket. Registered with the match routes only (`MATCH_VERIFY=1`): the ledger is
 * dark without them.
 */
export function tournamentRoutes(app: FastifyInstance, deps: AppDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const limits: TournamentLimits = { ...DEFAULT_TOURNAMENT_LIMITS, ...cfg.tournaments };
  const now = cfg.now ?? deps.auth?.now ?? Date.now;
  const budgets = new AuthBudgets(BUDGET_BUCKETS);
  const store = deps.store.tournaments;

  app.post(ROUTES.tournamentRegistration.path, { bodyLimit: TOURNAMENT_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const id = proof.accountId;
    if (!budgets.take([[`t:r:m:${id}`, limits.registrationsPerMinute, MINUTE], [`t:r:h:${id}`, limits.registrationsPerHour, HOUR]], now())) {
      return reply.code(429).header('Retry-After', '60').send({ error: 'rate-limit' });
    }
    if (!isTournamentRegistration(req.body)) return reply.code(400).send({ error: 'invalid-registration' });
    const res = await store.register(proof, device, { ...req.body, at: now() });
    switch (res.kind) {
      case 'booked': return reply.code(201).send({ status: 'booked' } satisfies TournamentRegistrationReply);
      case 'already': return reply.code(200).send({ status: 'already' } satisfies TournamentRegistrationReply);
      case 'unknown-profile': return reply.code(400).send({ error: 'unknown-profile' });
      case 'unsettled': return reply.code(409).send({ error: 'unsettled' });
      case 'refused': return reply.code(422).send({ error: 'refused' });
    }
  });
}
