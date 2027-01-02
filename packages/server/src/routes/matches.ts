import { randomBytes, randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  MATCH_BODY_LIMIT, MATCH_ERROR_CODES, MATCH_LOG_BYTES, MATCH_LOG_TICKS, MATCH_TICKET_BODY_LIMIT, MATCH_TICKET_TTL_MS, ROUTES,
  isMatchCheckpoint, isMatchJoinRequest, isMatchPublicIdCheck, isMatchRankedPassRequest, isMatchSubmission, isMatchTicketRequest, isQuestVisitRequest, sameEventPlaylist, weeklyEventAt,
  type EventPlaylist, type MatchRankedPass, type MatchStartReply, type MatchTicketStatus,
} from '@wobble/shared';
import { CANONICAL_VERSION, careerOpponent, isMovesRules, LIVE_INPUT_BOUNDS, scanInputBody } from '@wobble/shared/match';
import type { DepsOf } from '../app';
import { matchDigest } from '../match-digest';
import { storedRules, submitLog, withRating, type SubmitLogResult } from '../match-submit';
import { DEFAULT_MATCH_LIMITS, MATCH_BUDGET_BUCKETS, createVerifier, type MatchLimits } from '../match-verifier';
import { DEFAULT_ENDINGS, type EndingLimits } from '../match-endings';
import { seatOf, storedVerdict, ticketOf, voidReasonOf, type StoredTicket } from '../match-store';
import type { PlaytestSetStore } from '../playtest-sets';
import { createRanked, type Ranked } from '../ranked';
import { commandAdmission } from '../http/command-admission';
import { careerRules } from '../career';
import { errorKind } from '../error-log';

type MatchErrorDescriptor = (typeof MATCH_ERROR_CODES)[keyof typeof MATCH_ERROR_CODES];
function sendMatchError(reply: FastifyReply, descriptor: MatchErrorDescriptor, details?: { expected?: string; reason?: string }) {
  reply.code(descriptor.status);
  if ('retryAfter' in descriptor) reply.header('Retry-After', descriptor.retryAfter);
  return reply.send({ error: descriptor.error, ...details });
}

const TICKET_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * What a seat reads of its ticket. An open ticket that never held evidence and is past its expiry reads `expired`, with no
 * result (design 9.5, rule 19, orchestrator ruling). Every upload answers `ticket-expired` then, except the give-up of a bot match,
 * which still settles the ticket (#2683).
 */
function statusOf(t: StoredTicket, now: number): MatchTicketStatus {
  if (t.status === 'void') return { status: 'void', reason: voidReasonOf(t) };
  if (t.status === 'open' && t.evidenceAt === null && t.expiresAt <= now) return { status: 'expired' };
  return { status: t.status, verdict: storedVerdict(t) };
}

export function matchesRoutes(app: FastifyInstance, deps: DepsOf<'matches' | 'rankedTurbo' | 'hashSecret', 'accounts' | 'matches' | 'quests' | 'ratings' | 'publicProfiles'>, deviceOf: (req: FastifyRequest) => Promise<string | null>, sets: Pick<PlaytestSetStore, 'find'>): Ranked | undefined {
  const cfg = deps.matches;
  if (!cfg?.enabled) return undefined;
  const limits: MatchLimits = { ...DEFAULT_MATCH_LIMITS, ...cfg.limits };
  const now = app.now;
  const serverVersion = cfg.version ?? CANONICAL_VERSION;
  const newId = cfg.newId ?? (() => randomBytes(16).toString('base64url'));
  const newSeed = cfg.newSeed ?? (() => randomInt(1, 2 ** 31));
  const verifier = createVerifier(limits, now, cfg.resimulate);
  const digestOf = cfg.digest ?? matchDigest;
  const admit = commandAdmission(app, deps, deviceOf, MATCH_BUDGET_BUCKETS);
  const store = deps.store.matches;
  const endings: EndingLimits = { ...DEFAULT_ENDINGS, ...cfg.endings };
  // Due online tickets are decided without waiting for a request (slice 3). Only with MATCH_VERIFY on, like the routes.
  const sweepMs = cfg.sweepMs ?? 30_000;
  if (sweepMs > 0) {
    let sweeping = false;
    const timer = setInterval(() => {
      if (sweeping) return;
      sweeping = true;
      store.settleDue(now(), 100, serverVersion, endings, now)
        .catch((e: unknown) => { console.error(`match sweep failed: ${errorKind(e)}`); }) // not `app.log`: Fastify's logger is off (#3155)
        .finally(() => { sweeping = false; });
    }, sweepMs);
    timer.unref();
    app.addHook('onClose', async () => { clearInterval(timer); });
  }

  const issueJoinBudget = { family: 'm:ij', perMinute: limits.issueJoinPerMinute, perHour: limits.issueJoinPerHour };
  const checkpointBudget = { family: 'm:c', perMinute: limits.checkpointPerMinute, perHour: limits.checkpointPerHour };
  const statusBudget = { family: 'm:st', perMinute: limits.statusPerMinute, perHour: limits.statusPerHour };
  const readBudget = { family: 'm:read', perMinute: limits.statusPerMinute, perHour: limits.statusPerHour };
  const submitBudget = { family: 'm:s', perMinute: limits.submitPerMinute, perHour: limits.submitPerHour };
  // #2706: an honest client marks or releases each ticket it was issued at most once, so the issue bounds fit; a family of its own
  // keeps the marks from spending the issue budget.
  const markBudget = { family: 'm:sr', perMinute: limits.issueJoinPerMinute, perHour: limits.issueJoinPerHour };
  const config = { surface: 'matches' as const };
  const small = { bodyLimit: MATCH_TICKET_BODY_LIMIT, config }, large = { bodyLimit: MATCH_BODY_LIMIT, config };

  app.post(ROUTES.matchTicket.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, issueJoinBudget);
    if (!isMatchTicketRequest(req.body)) return sendMatchError(reply, MATCH_ERROR_CODES.invalidTicket);
    const body = req.body;
    if (body.version !== serverVersion) return sendMatchError(reply, MATCH_ERROR_CODES.versionMismatch, { expected: serverVersion });
    // Any set that was ever active: both sides agreed on it before the ticket, and an admin may have changed the numbers since (#3065).
    const moves = body.rules.moves, saved = isMovesRules(moves) && moves !== 1 && await sets.find(moves) !== null;
    let rules = storedRules(body, saved);
    if (!rules) return sendMatchError(reply, MATCH_ERROR_CODES.invalidTicket);
    // A career ticket (#1725) plays exactly its opponent's record: level, personality and rules; the store checks the step.
    if (body.career) {
      const opponent = careerOpponent(body.career), record = opponent && careerRules(opponent, rules);
      if (!record) return sendMatchError(reply, MATCH_ERROR_CODES.careerUnavailable);
      rules = record;
    }
    const at = now();
    // An API request cannot prove which button was pressed; it proves admission to the running event with its exact rules (#1586).
    let event: EventPlaylist | null = null;
    if (body.event) {
      const ev = weeklyEventAt(at);
      const exact = (Object.keys(ev.rules) as (keyof typeof ev.rules)[]).every(k => rules.custom[k] === ev.rules[k]) && rules.turbo === false && rules.setsMode === 1 && rules.moves === undefined;
      if (!sameEventPlaylist(body.event, ev) || !exact) return sendMatchError(reply, MATCH_ERROR_CODES.eventUnavailable);
      event = { kind: 'event', catalogVersion: ev.catalogVersion, weekId: ev.weekId, eventId: ev.eventId };
    }
    // initialFrame is the client's scene clock, fixed here before the client learns the seed, so it cannot be searched
    // against the bot's random draws; any value in range is one an honest client reaches by idling in the menus.
    const issued = await store.issue(proof, device, {
      // Whatever the body holds: only the server's own ranked queue (`ranked.ts`) issues a ranked ticket.
      id: newId(), ranked: false, profileId: body.profiles ? body.profiles[0] : body.profileId ?? null, declared: body.declared, mode: body.mode,
      // A local ticket names the profile of each side (#1346): side 1 is stored as a second seat of this account.
      localSeat: body.profiles?.[1] ? { profileId: body.profiles[1], declared: body.declared1! } : null, rules, seed: newSeed(), initialFrame: body.initialFrame ?? 0,
      version: serverVersion, issuedAt: at, expiresAt: at + MATCH_TICKET_TTL_MS, bracketId: body.bracketId ?? null, event, career: body.career ?? null,
    }, limits.maxOpenTickets);
    switch (issued.kind) {
      case 'ok': return reply.code(201).send(ticketOf(issued.ticket, 0));
      case 'unknown-profile': return sendMatchError(reply, MATCH_ERROR_CODES.unknownProfile);
      // A tournament ticket needs an unpaid bracket of this account (#1497): a missing, foreign or paid one is the same answer.
      case 'unknown-bracket': return sendMatchError(reply, MATCH_ERROR_CODES.unknownBracket);
      // A career opponent beyond the profile's next one (#1725).
      case 'career-locked': return sendMatchError(reply, MATCH_ERROR_CODES.careerLocked);
      // A match that does not follow in its Bonus Run (#3118).
      case 'run-order': return sendMatchError(reply, MATCH_ERROR_CODES.runOrder, issued.from === null ? undefined : { reason: String(issued.from) });
      case 'too-many': return sendMatchError(reply, MATCH_ERROR_CODES.tooManyTickets);
    }
  });

  const ranked = createRanked({ now, store, newId, newSeed, serverVersion, maxOpen: limits.maxOpenTickets, log: line => { console.error(line); } });
  // The pass is how an account tells the signal socket (which carries none) who it is: single use, 60 s, one live per account.
  app.post(ROUTES.matchRankedPass.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, issueJoinBudget);
    if (!isMatchRankedPassRequest(req.body)) return sendMatchError(reply, MATCH_ERROR_CODES.invalidPassRequest);
    const body = req.body;
    if (body.version !== serverVersion) return sendMatchError(reply, MATCH_ERROR_CODES.versionMismatch, { expected: serverVersion });
    // The same profile check as issue and join, so a pass never carries a claim the ticket would refuse.
    if (body.profileId !== undefined && !(await store.ownsProfile(proof, device, body.profileId))) return sendMatchError(reply, MATCH_ERROR_CODES.unknownProfile);
    // Switched off (#2926), every pass is Classic and the reply names no mode, like a server from before the modes.
    const mode = deps.rankedTurbo ? body.mode ?? 'classic' : 'classic';
    const pass = ranked.pass({ accountId: proof.accountId, proof, device, profileId: body.profileId ?? null, declared: body.declared, version: body.version, mode });
    return reply.code(201).send((deps.rankedTurbo ? { ...pass, mode } : pass) satisfies MatchRankedPass);
  });

  // Server quests (#1345), shadow: the W01 visit event. The day is the server's, in the profile's stored zone; the body names
  // only the profile. Budget: the status read's, a cheap per-account write.
  app.post(ROUTES.questVisit.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, statusBudget);
    if (!isQuestVisitRequest(req.body)) return reply.code(400).send({ error: 'invalid-visit' });
    const res = await deps.store.quests.visit(proof, device, req.body.profileId, now());
    return res === 'ok' ? reply.code(204).send() : sendMatchError(reply, MATCH_ERROR_CODES.unknownProfile);
  });

  app.post<{ Params: { id: string } }>(ROUTES.matchJoin.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, issueJoinBudget);
    if (!isMatchJoinRequest(req.body)) return sendMatchError(reply, MATCH_ERROR_CODES.invalidJoin);
    if (!TICKET_ID.test(req.params.id)) return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
    const res = await store.join(proof, device, req.params.id, { now: now(), clock: now, version: req.body.version, serverVersion, profileId: req.body.profileId ?? null, declared: req.body.declared });
    switch (res.kind) {
      case 'ok': return reply.code(200).send(ticketOf(res.ticket, 1));
      case 'not-found': return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
      case 'taken': return sendMatchError(reply, MATCH_ERROR_CODES.ticketTaken);
      case 'same-account': return sendMatchError(reply, MATCH_ERROR_CODES.sameAccount);
      case 'expired': return sendMatchError(reply, MATCH_ERROR_CODES.ticketExpired);
      case 'version': return sendMatchError(reply, MATCH_ERROR_CODES.versionMismatch, { expected: serverVersion });
      case 'unknown-profile': return sendMatchError(reply, MATCH_ERROR_CODES.unknownProfile);
      case 'void': return sendMatchError(reply, MATCH_ERROR_CODES.ticketVoid, { reason: 'version' });
    }
  });

  function mapSubmission(reply: FastifyReply, res: SubmitLogResult) {
    switch (res.kind) {
      case 'verdict': return reply.code(res.verdict.status === 'accepted' ? 200 : res.verdict.status === 'pending' ? 202 : 422).send(res.verdict);
      case 'not-found': return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
      case 'unjoined': return sendMatchError(reply, MATCH_ERROR_CODES.ticketUnjoined);
      case 'used': return sendMatchError(reply, MATCH_ERROR_CODES.ticketUsed);
      case 'expired': return sendMatchError(reply, MATCH_ERROR_CODES.ticketExpired);
      case 'timeout': return sendMatchError(reply, MATCH_ERROR_CODES.verifierTimeout);
      case 'invalid-log': return sendMatchError(reply, MATCH_ERROR_CODES.invalidLog);
      // No penalty: the deploy changed the canonical version (this server cannot verify the old one; start a new ticket), or an
      // agreed idle log had no winner (slice 3).
      case 'void': return sendMatchError(reply, MATCH_ERROR_CODES.ticketVoid, { reason: res.reason });
      // The match before in the run is undecided (#3118): every client keeps such a log and sends it again.
      case 'waits':
      case 'busy': return sendMatchError(reply, MATCH_ERROR_CODES.verifierBusy);
    }
  }

  app.post<{ Params: { id: string } }>(ROUTES.matchResult.path, large, async (req, reply) => {
    const { proof, device } = await admit(req, reply, submitBudget);
    // The log counts from here: a local log is bounded by the wall time to its arrival (`judge`), never by the verifier's queue.
    const arrivedAt = now();
    // 1. Shape, bytes, frames and a structural scan of the text against the live input ranges: nothing is expanded yet.
    // Any length passes the shape check here: a log longer than the tick cap answers 413, after the byte limit.
    if (!isMatchSubmission(req.body, Infinity)) return sendMatchError(reply, MATCH_ERROR_CODES.invalidLog);
    const { body, length } = req.body;
    if (Buffer.byteLength(body) > MATCH_LOG_BYTES) return sendMatchError(reply, MATCH_ERROR_CODES.logTooLarge);
    if (length > MATCH_LOG_TICKS) return sendMatchError(reply, MATCH_ERROR_CODES.logTooLong);
    // A log with the inputs of four places (#3327) fits a ticket for two against two only: `submitLog` checks it against the ticket.
    const four = !scanInputBody(body, length, LIVE_INPUT_BOUNDS);
    if (four && !scanInputBody(body, length, LIVE_INPUT_BOUNDS, 4)) return sendMatchError(reply, MATCH_ERROR_CODES.invalidLog);
    const id = req.params.id;
    if (!TICKET_ID.test(id)) return sendMatchError(reply, MATCH_ERROR_CODES.notFound);

    const res = await submitLog({ store, ratings: deps.store.ratings, verifier, digest: digestOf, endings, serverVersion }, { proof, device, id, submission: req.body, four, receipt: randomBytes(8).toString('hex'), arrivedAt }, now);
    return mapSubmission(reply, res);
  });

  app.post<{ Params: { id: string } }>(ROUTES.matchCheckpoint.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, checkpointBudget);
    if (!isMatchCheckpoint(req.body)) return sendMatchError(reply, MATCH_ERROR_CODES.invalidCheckpoint);
    if (!TICKET_ID.test(req.params.id)) return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
    const res = await store.checkpoint(proof, device, req.params.id, { tick: req.body.tick, digest: req.body.digest, now: now(), serverVersion, clock: now }, endings);
    switch (res.kind) {
      case 'ok': return reply.code(204).send();
      case 'not-found': return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
      case 'not-online': return sendMatchError(reply, MATCH_ERROR_CODES.ticketNotOnline);
      case 'unjoined': return sendMatchError(reply, MATCH_ERROR_CODES.ticketUnjoined);
      case 'closed': return sendMatchError(reply, MATCH_ERROR_CODES.ticketClosed);
      case 'expired': return sendMatchError(reply, MATCH_ERROR_CODES.ticketExpired);
      case 'void': return sendMatchError(reply, MATCH_ERROR_CODES.ticketVoid);
      case 'regress': return sendMatchError(reply, MATCH_ERROR_CODES.checkpointRegress);
      case 'conflict': return sendMatchError(reply, MATCH_ERROR_CODES.checkpointConflict);
      case 'past-end': return sendMatchError(reply, MATCH_ERROR_CODES.checkpointPastEnd);
      // Further than the time since the ticket allows: no real client gets there.
      case 'ahead': return sendMatchError(reply, MATCH_ERROR_CODES.checkpointAhead);
    }
  });

  // A status read is a write: it voids an open ticket of another version, records the seat's presence on an open online
  // ticket and runs the decision table (the sweep does the same at each `due_at`), so a seat never reads a stale `pending`.
  app.get<{ Params: { id: string } }>(ROUTES.matchStatus.path, { config }, async (req, reply) => {
    const { proof, device } = await admit(req, reply, statusBudget);
    if (!TICKET_ID.test(req.params.id)) return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
    // The time the store read under the lock also derives `expired`, so every later request but a bot give-up (#2683) gets the same answer.
    let at = now();
    const t = await store.status(proof, device, req.params.id, at, serverVersion, endings, () => (at = now()));
    if (!t) return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
    const body = statusOf(t, at);
    return reply.code(200).send('verdict' in body ? { ...body, verdict: await withRating(deps.store.ratings, proof, device, t, body.verdict) } : body);
  });

  // #2706 (maintainer decision): the start mark of a local ticket, then the release of one that never got it. Both write under the
  // ticket's row lock; a released ticket closes void (`released`) and is no hidden loss for the podium path or the streak.
  app.post<{ Params: { id: string } }>(ROUTES.matchStart.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, markBudget);
    if (!TICKET_ID.test(req.params.id)) return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
    const res = await store.markStarted(proof, device, req.params.id, now(), serverVersion);
    switch (res.kind) {
      case 'ok': return reply.code(200).send({ seed: res.seed } satisfies MatchStartReply);
      case 'not-found': return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
      case 'online': return sendMatchError(reply, MATCH_ERROR_CODES.ticketOnline);
      case 'closed': return sendMatchError(reply, MATCH_ERROR_CODES.ticketClosed);
    }
  });
  app.post<{ Params: { id: string } }>(ROUTES.matchRelease.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, markBudget);
    if (!TICKET_ID.test(req.params.id)) return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
    const res = await store.release(proof, device, req.params.id, now());
    switch (res.kind) {
      case 'released': return reply.code(204).send();
      case 'not-found': return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
      case 'online': return sendMatchError(reply, MATCH_ERROR_CODES.ticketOnline);
      case 'started': return sendMatchError(reply, MATCH_ERROR_CODES.ticketStarted);
      case 'closed': return sendMatchError(reply, MATCH_ERROR_CODES.ticketClosed);
    }
  });

  // #2370: a hello public id is only the peer's claim. A seat asks here whether it is the public id of the account in the
  // other seat; the answer names no id. A local ticket or an unjoined seat 1 holds no other account: never confirmed.
  app.post<{ Params: { id: string } }>(ROUTES.matchPublicId.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, readBudget);
    if (!isMatchPublicIdCheck(req.body)) return sendMatchError(reply, MATCH_ERROR_CODES.invalidPublicIdCheck);
    if (!TICKET_ID.test(req.params.id)) return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
    const t = await store.read(proof, device, req.params.id);
    const seat = t ? seatOf(t, proof.accountId) : null;
    if (!t || seat === null) return sendMatchError(reply, MATCH_ERROR_CODES.notFound);
    const other = t.mode === 'online' ? (seat === 0 ? t.opponentAccountId : t.accountId) : null;
    const confirmed = other !== null && other !== proof.accountId && await deps.store.publicProfiles.publicIdOf(other) === req.body.publicId;
    return reply.code(200).send({ confirmed });
  });
  return ranked;
}
