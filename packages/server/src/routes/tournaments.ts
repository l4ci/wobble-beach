import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, isTournamentBracketRequest, isTournamentRegistration, type TournamentBracket, type TournamentRegistrationReply } from '@wobble/shared';
import type { DepsOf } from '../app';
import { commandAdmission } from '../http/command-admission';

/**
 * Registrations and bracket openings per account: a bracket per profile and a retry fit, a script does not. A bracket per
 * tournament played (a few an hour, a rematch included). Tests lower them.
 */
export interface TournamentLimits { registrationsPerMinute: number; registrationsPerHour: number; bracketsPerMinute: number; bracketsPerHour: number }
export const DEFAULT_TOURNAMENT_LIMITS: TournamentLimits = { registrationsPerMinute: 30, registrationsPerHour: 300, bracketsPerMinute: 10, bracketsPerHour: 60 };
/** Bytes of a registration: 32 matches of a 64-character ticket id and the profile id come to about 3 KB. */
export const TOURNAMENT_BODY_LIMIT = 8192;

/**
 * The tournament podium (#1346 T6, #1497): a signed-in player opens a bracket before a local tournament (its tournament tickets
 * name it), and the winner registers the complete path it played; the server books the podium gold in the shadow ledger, once per
 * bracket. Registered with the match routes only (`MATCH_VERIFY=1`): the ledger is dark without them.
 */
export function tournamentRoutes(app: FastifyInstance, deps: DepsOf<'matches' | 'hashSecret', 'accounts' | 'tournaments'>, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const limits: TournamentLimits = { ...DEFAULT_TOURNAMENT_LIMITS, ...cfg.tournaments };
  const now = app.now;
  const admit = commandAdmission(app, deps, deviceOf);
  const bracketBudget = { family: 't:b', perMinute: limits.bracketsPerMinute, perHour: limits.bracketsPerHour };
  const registrationBudget = { family: 't:r', perMinute: limits.registrationsPerMinute, perHour: limits.registrationsPerHour };
  const store = deps.store.tournaments;
  const newId = (): string => randomBytes(16).toString('base64url');

  app.post(ROUTES.tournamentBracket.path, { config: { surface: 'matches' } }, async (req, reply) => {
    const { proof, device } = await admit(req, reply, bracketBudget);
    if (!isTournamentBracketRequest(req.body)) return reply.code(400).send({ error: 'invalid-bracket' });
    const opened = await store.openBracket(proof, device, { id: newId(), format: req.body.format, players: req.body.players, at: now() });
    const { bracket } = opened;
    return reply.code(201).send({ bracketId: bracket.id, format: bracket.format, players: bracket.players } satisfies TournamentBracket);
  });

  app.post(ROUTES.tournamentRegistration.path, { bodyLimit: TOURNAMENT_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    const { proof, device } = await admit(req, reply, registrationBudget);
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
