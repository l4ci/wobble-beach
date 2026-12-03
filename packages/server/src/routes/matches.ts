import { randomBytes, randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  MATCH_BODY_LIMIT, MATCH_CHECKPOINT_STRIDE, MATCH_LOG_BYTES, MATCH_LOG_TICKS, MATCH_TICKET_BODY_LIMIT, MATCH_TICKET_TTL_MS, RATING_PROVISIONAL_GAMES, ROUTES,
  isMatchCheckpoint, isMatchJoinRequest, isMatchRankedPassRequest, isMatchTicketRequest, isQuestVisitRequest, sameEventPlaylist, weeklyEventAt,
  type EventPlaylist, type MatchRejectReason, type MatchSeatRating, type MatchStoredRules, type MatchVerdict, type MatchTicketRequest, type MatchTicketStatus, type VerifiedResult,
} from '@wobble/shared';
import { CANONICAL_VERSION, CUSTOM_CHOICES, DIFF, careerOpponent, LIVE_INPUT_BOUNDS, ONLINE_LEVEL, idleSides, isBotPersonality, inputFrames, scanInputBody, type CanonicalOutcome, type ReplayHead, type ReplayRules } from '@wobble/shared/match';
import type { AppDeps } from '../app';
import type { AccountProof } from '../account-save-store';
import { matchChain, matchDigest } from '../match-digest';
import { DEFAULT_MATCH_LIMITS, MATCH_BUDGET_BUCKETS, VerifierBusyError, VerifierTimeoutError, createVerifier, type MatchLimits } from '../match-verifier';
import { DEFAULT_ENDINGS, allowedTicks, encodeTrail, endFactsOf, type EndingLimits } from '../match-endings';
import { storedVerdict, ticketOf, voidReasonOf, type CommitResult, type Outcome, type StoredTicket } from '../match-store';
import { createRanked, type Ranked } from '../ranked';
import { commandAdmission } from '../http/command-admission';
import { careerRules } from '../career';

const TICKET_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Rules a client may ask for: every custom field one of the allowed choices, the level a known bot level, each personality a known one. Online forces its level. */
export function storedRules(req: MatchTicketRequest): MatchStoredRules | null {
  // A client from before #1691 to #1698 sends no modifier fields: they are the default.
  const sent: Partial<MatchTicketRequest['rules']['custom']> = req.rules.custom;
  const c = { ...req.rules.custom, net: sent.net ?? 1, bounce: sent.bounce ?? 1, blob: sent.blob ?? 1, golden: sent.golden ?? false, time: sent.time ?? 0, catchup: sent.catchup ?? false, speedup: sent.speedup ?? false, jump: sent.jump ?? 1 };
  for (const k of ['speed', 'sets', 'points', 'deuce', 'gravity', 'ball', 'touches', 'net', 'bounce', 'blob', 'golden', 'time', 'catchup', 'speedup', 'jump'] as const) {
    if (!(CUSTOM_CHOICES[k] as readonly unknown[]).includes(c[k])) return null;
  }
  let level = req.mode === 'online' ? ONLINE_LEVEL : req.level ?? 1;
  if (!Number.isInteger(level) || level < 0 || level >= DIFF.length) return null;
  if (req.mode === 'online') level = ONLINE_LEVEL;
  // A bot personality (#1724) must be one the boundary knows, like the level; none plays `classic`. Online has no bot: not stored.
  const personality = req.mode === 'online' ? undefined : req.personality;
  if (personality && !personality.every(isBotPersonality)) return null;
  return {
    mode: req.mode, turbo: req.rules.turbo, setsMode: req.rules.setsMode, level, ...(personality ? { personality: [personality[0], personality[1]] } : {}),
    custom: { on: c.on, speed: c.speed, sets: c.sets, points: c.points, deuce: c.deuce, gravity: c.gravity, ball: c.ball, touches: c.touches, net: c.net, bounce: c.bounce, blob: c.blob, golden: c.golden, time: c.time, catchup: c.catchup, speedup: c.speedup, jump: c.jump },
  };
}

/** The verified result of a finished log, from the state of its game-over tick. */
function resultOf(t: StoredTicket, o: CanonicalOutcome & { finish: NonNullable<CanonicalOutcome['finish']> }): VerifiedResult {
  const s = o.state;
  return {
    ticketId: t.id, mode: t.mode, version: t.version, winner: o.finish.winner,
    score: [s.score[0], s.score[1]], sets: [s.sets[0], s.sets[1]], setScores: s.setScores.map(p => [p[0], p[1]] as [number, number]),
    smashes: [s.stats.smashes[0], s.stats.smashes[1]], touches: [s.stats.touches[0], s.stats.touches[1]], ticks: o.ticks, playSeconds: s.playSeconds, checksum: o.checksum >>> 0,
  };
}

/**
 * What the re-simulation found, against the claimed length and checksum. A local ticket needs a game over on the last frame.
 * Any log, local or online, may be no longer than the time from the ticket's start (the join of an online ticket, else its issue)
 * to `at` allows at the ticket's tick rate (design 9.7; #1497 for local tickets: a real client plays a match in wall time, so a
 * log sent right after its ticket was issued is a replayed or a made-up one). `at` is the receipt marker of an online log and the
 * arrival of a local one, never later than the verifier's queue. An online log, finished or not (AFK, departure: slice 3), carries
 * the seat's end as facts (checksum trail, digest chain, score events), for the ticket to be decided later (`match-endings.ts`).
 */
function judge(t: StoredTicket, o: CanonicalOutcome, length: number, checksum: number, at: number, lim: EndingLimits, chain: Buffer | null): Outcome {
  const computed = o.checksum >>> 0;
  const detail = { ticks: o.ticks, claimed: checksum, computed };
  let reason: MatchRejectReason | null = null;
  if (!o.finish && !chain) reason = 'no-finish';
  else if (length > allowedTicks(t, at, lim)) reason = 'too-fast';
  else if (o.ticks !== length) reason = 'trailing-frames';
  else if (computed !== checksum) reason = 'checksum';
  if (reason) return { ok: false, reason, detail };
  const result = o.finish ? resultOf(t, { ...o, finish: o.finish }) : null;
  const end = chain && { at, length, checksum: computed, finished: !!o.finish, end: endFactsOf(o), trail: encodeTrail(o.trail), chain: chain.toString('base64'), events: o.events };
  // Local two-player: the ledger pays a side that never sent input nothing, as the client settles it (#1343).
  return { ok: true, result, end, ...(t.mode === '2p' ? { idle: idleSides('2p', o.activity) } : {}) };
}

/**
 * What a seat reads of its ticket. An open ticket that never held evidence and is past its expiry reads `expired`, with no
 * result: every upload answers `ticket-expired` then, and nothing will close it (design 9.5, rule 19, orchestrator ruling).
 */
function statusOf(t: StoredTicket, now: number): MatchTicketStatus {
  if (t.status === 'void') return { status: 'void', reason: voidReasonOf(t) };
  if (t.status === 'open' && t.evidenceAt === null && t.expiresAt <= now) return { status: 'expired' };
  return { status: t.status, verdict: storedVerdict(t) };
}

/**
 * The reading seat's own step in a settled ranked ticket (#1424), from the row its settlement wrote: `rated`, or `unrated` when
 * the result changed no rating (the reason, a held pair, stays in the server log). Undefined for an unranked ticket and for one
 * that kept no step (settled before #1424): the client then shows the step as unknown, never as "no change".
 */
async function seatRating(deps: AppDeps, proof: AccountProof, device: string, t: Pick<StoredTicket, 'id' | 'ranked'>): Promise<MatchSeatRating | undefined> {
  if (!t.ranked) return undefined;
  const c = await deps.store.ratings.change(proof, device, t.id);
  if (!c) return undefined;
  if (c.kind === 'unrated') return c;
  return { kind: 'rated', before: c.games === 1 ? null : c.before, after: c.after, games: c.games, provisional: c.games < RATING_PROVISIONAL_GAMES };
}
/** `v` with the reading seat's `rating` when it is an accepted verdict of a ranked ticket. */
async function withRating(deps: AppDeps, proof: AccountProof, device: string, t: Pick<StoredTicket, 'id' | 'ranked'> | null, v: MatchVerdict): Promise<MatchVerdict> {
  if (v.status !== 'accepted' || !t) return v;
  const rating = await seatRating(deps, proof, device, t);
  return rating ? { ...v, rating } : v;
}

/**
 * One line per refused result submission (#1469): the ticket id, the submitting seat and the reason only, never an account id,
 * profile id or address. A refused log on an online ticket leaves it open, so `rating-unchanged` alone would miss it.
 */
export const logResultRejected = (ticket: string, seat: 0 | 1, reason: MatchRejectReason, log: (line: string) => void = line => console.info(line)): void => {
  log(JSON.stringify({ event: 'result-rejected', ticket, seat, reason }));
};

export function matchesRoutes(app: FastifyInstance, deps: AppDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>): Ranked | undefined {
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
        .catch((e: unknown) => { app.log.error({ err: { name: e instanceof Error ? e.name : 'unknown' } }, 'match sweep failed'); })
        .finally(() => { sweeping = false; });
    }, sweepMs);
    timer.unref();
    app.addHook('onClose', async () => { clearInterval(timer); });
  }

  const issueJoinBudget = { family: 'm:ij', perMinute: limits.issueJoinPerMinute, perHour: limits.issueJoinPerHour };
  const checkpointBudget = { family: 'm:c', perMinute: limits.checkpointPerMinute, perHour: limits.checkpointPerHour };
  const statusBudget = { family: 'm:st', perMinute: limits.statusPerMinute, perHour: limits.statusPerHour };
  const submitBudget = { family: 'm:s', perMinute: limits.submitPerMinute, perHour: limits.submitPerHour };
  const config = { surface: 'matches' as const };
  const small = { bodyLimit: MATCH_TICKET_BODY_LIMIT, config }, large = { bodyLimit: MATCH_BODY_LIMIT, config };

  app.post(ROUTES.matchTicket.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, issueJoinBudget);
    if (!isMatchTicketRequest(req.body)) return reply.code(400).send({ error: 'invalid-ticket' });
    const body = req.body;
    if (body.version !== serverVersion) return reply.code(409).send({ error: 'version-mismatch', expected: serverVersion });
    let rules = storedRules(body);
    if (!rules) return reply.code(400).send({ error: 'invalid-ticket' });
    // A career ticket (#1725) plays exactly its opponent's record: level, personality and rules; the store checks the step.
    if (body.career) {
      const opponent = careerOpponent(body.career), record = opponent && careerRules(opponent, rules);
      if (!record) return reply.code(400).send({ error: 'career-unavailable' });
      rules = record;
    }
    const at = now();
    // An API request cannot prove which button was pressed; it proves admission to the running event with its exact rules (#1586).
    let event: EventPlaylist | null = null;
    if (body.event) {
      const ev = weeklyEventAt(at);
      const exact = (Object.keys(ev.rules) as (keyof typeof ev.rules)[]).every(k => rules.custom[k] === ev.rules[k]) && rules.turbo === false && rules.setsMode === 1;
      if (!sameEventPlaylist(body.event, ev) || !exact) return reply.code(400).send({ error: 'event-unavailable' });
      event = { kind: 'event', catalogVersion: 1, weekId: ev.weekId, eventId: ev.eventId };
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
      case 'unknown-profile': return reply.code(400).send({ error: 'unknown-profile' });
      // A tournament ticket needs an unpaid bracket of this account (#1497): a missing, foreign or paid one is the same answer.
      case 'unknown-bracket': return reply.code(400).send({ error: 'unknown-bracket' });
      // A career opponent beyond the profile's next one (#1725).
      case 'career-locked': return reply.code(400).send({ error: 'career-locked' });
      case 'too-many': return reply.code(429).send({ error: 'too-many-tickets' });
    }
  });

  const ranked = createRanked({ now, store, newId, newSeed, serverVersion, maxOpen: limits.maxOpenTickets, log: line => { app.log.warn(line); } });
  // The pass is how an account tells the signal socket (which carries none) who it is: single use, 60 s, one live per account.
  app.post(ROUTES.matchRankedPass.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, issueJoinBudget);
    if (!isMatchRankedPassRequest(req.body)) return reply.code(400).send({ error: 'invalid-pass-request' });
    const body = req.body;
    if (body.version !== serverVersion) return reply.code(409).send({ error: 'version-mismatch', expected: serverVersion });
    // The same profile check as issue and join, so a pass never carries a claim the ticket would refuse.
    if (body.profileId !== undefined && !(await store.ownsProfile(proof, device, body.profileId))) return reply.code(400).send({ error: 'unknown-profile' });
    return reply.code(201).send(ranked.pass({ accountId: proof.accountId, proof, device, profileId: body.profileId ?? null, declared: body.declared, version: body.version }));
  });

  // Server quests (#1345), shadow: the W01 visit event. The day is the server's, in the profile's stored zone; the body names
  // only the profile. Budget: the status read's, a cheap per-account write.
  app.post(ROUTES.questVisit.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, statusBudget);
    if (!isQuestVisitRequest(req.body)) return reply.code(400).send({ error: 'invalid-visit' });
    const res = await deps.store.quests.visit(proof, device, req.body.profileId, now());
    return res === 'ok' ? reply.code(204).send() : reply.code(400).send({ error: 'unknown-profile' });
  });

  app.post<{ Params: { id: string } }>(ROUTES.matchJoin.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, issueJoinBudget);
    if (!isMatchJoinRequest(req.body)) return reply.code(400).send({ error: 'invalid-join' });
    if (!TICKET_ID.test(req.params.id)) return reply.code(404).send({ error: 'not-found' });
    const res = await store.join(proof, device, req.params.id, { now: now(), version: req.body.version, serverVersion, profileId: req.body.profileId ?? null, declared: req.body.declared });
    switch (res.kind) {
      case 'ok': return reply.code(200).send(ticketOf(res.ticket, 1));
      case 'not-found': return reply.code(404).send({ error: 'not-found' });
      case 'taken': return reply.code(409).send({ error: 'ticket-taken' });
      case 'same-account': return reply.code(409).send({ error: 'same-account' });
      case 'expired': return reply.code(410).send({ error: 'ticket-expired' });
      case 'version': return reply.code(409).send({ error: 'version-mismatch', expected: serverVersion });
      case 'unknown-profile': return reply.code(400).send({ error: 'unknown-profile' });
      case 'void': return reply.code(409).send({ error: 'ticket-void', reason: 'version' });
    }
  });

  app.post<{ Params: { id: string } }>(ROUTES.matchResult.path, large, async (req, reply) => {
    const { proof, device } = await admit(req, reply, submitBudget);
    // The log counts from here: a local log is bounded by the wall time to its arrival (`judge`), never by the verifier's queue.
    const arrivedAt = now();
    // 1. Shape, bytes, frames and a structural scan of the text against the live input ranges: nothing is expanded yet.
    const b = req.body as Record<string, unknown> | null | undefined;
    if (typeof b !== 'object' || b === null || typeof b.body !== 'string' || typeof b.length !== 'number' || !Number.isInteger(b.length) || b.length < 1
      || typeof b.checksum !== 'number' || !Number.isInteger(b.checksum) || b.checksum < 0 || b.checksum > 0xffff_ffff) return reply.code(400).send({ error: 'invalid-log' });
    const { body, length, checksum } = b as { body: string; length: number; checksum: number };
    if (Buffer.byteLength(body) > MATCH_LOG_BYTES) return reply.code(413).send({ error: 'log-too-large' });
    if (length > MATCH_LOG_TICKS) return reply.code(413).send({ error: 'log-too-long' });
    if (!scanInputBody(body, length, LIVE_INPUT_BOUNDS)) return reply.code(400).send({ error: 'invalid-log' });
    const id = req.params.id;
    if (!TICKET_ID.test(id)) return reply.code(404).send({ error: 'not-found' });

    // 2. The ticket row answers every state that needs no log (unknown, foreign, void, unjoined, expired, used without a digest).
    //    On an open online ticket it also stores the receipt marker and presence, before the log waits for the verifier.
    const receipt = randomBytes(8).toString('hex');
    let res: CommitResult = await store.commit(proof, device, id, { digest: null, now: now(), serverVersion, outcome: null, length, endings, receipt, arrivedAt, clock: now });
    if (res.kind === 'digest') {
      // 3. An open ticket of this account, or one where this seat stored a digest (a repeat): digest and re-simulation run
      //    inside the bounded verifier, sharing one compute budget. Database calls never hold a slot.
      try {
        const budget = { spentMs: 0 };
        const digest = await verifier.run(slot => digestOf(id, length, inputFrames(body, length), slot.check), budget);
        const step = await store.commit(proof, device, id, { digest, now: now(), serverVersion, outcome: null, length, endings, receipt, clock: now });
        if (step.kind !== 'verify') res = step;
        else {
          const t = step.ticket;
          const head: ReplayHead & { rules: ReplayRules } = { seed: t.seed, initialFrame: t.initialFrame, rules: t.rules };
          const seat = t.accountId === proof.accountId ? 0 : 1;
          const received = t.mode === 'online' ? t.received[seat].find(m => m.id === receipt)?.at : arrivedAt;
          if (received === undefined) throw new VerifierTimeoutError();
          const outcome = await verifier.run(async slot => {
            // Online: also keep the checksum trail, the digest chain and the score events, the facts later decisions read.
            const simulated = await slot.resimulate(head, body, length, t.mode === 'online' ? MATCH_CHECKPOINT_STRIDE : 0);
            const chain = t.mode === 'online' ? await matchChain(id, length, inputFrames(body, length), MATCH_CHECKPOINT_STRIDE, slot.check) : null;
            return judge(t, simulated, length, checksum, received, endings, chain);
          }, budget);
          // 4. Outside the slot, re-check under the row lock (including receipt eviction) and write.
          res = await store.commit(proof, device, id, { digest, now: now(), serverVersion, length, endings, receipt, clock: now, outcome });
        }
      } catch (e) {
        // The ticket stays open: an infrastructure limit is retryable.
        if (e instanceof VerifierBusyError) return reply.code(503).header('Retry-After', '5').send({ error: 'verifier-busy' });
        if (e instanceof VerifierTimeoutError) return reply.code(503).header('Retry-After', '30').send({ error: 'verifier-timeout' });
        throw e;
      }
    }
    switch (res.kind) {
      case 'verdict': {
        if (res.verdict.status === 'rejected') {
          const t = await store.read(proof, device, id);
          if (t) logResultRejected(id, t.accountId === proof.accountId ? 0 : 1, res.verdict.reason);
        }
        const v = res.verdict.status === 'accepted' ? await withRating(deps, proof, device, await store.read(proof, device, id), res.verdict) : res.verdict;
        return reply.code(v.status === 'accepted' ? 200 : v.status === 'pending' ? 202 : 422).send(v);
      }
      case 'not-found': return reply.code(404).send({ error: 'not-found' });
      case 'unjoined': return reply.code(409).send({ error: 'ticket-unjoined' });
      case 'used': return reply.code(409).send({ error: 'ticket-used' });
      case 'expired': return reply.code(410).send({ error: 'ticket-expired' });
      case 'receipt-lost': return reply.code(503).header('Retry-After', '30').send({ error: 'verifier-timeout' });
      // No penalty: the deploy changed the canonical version (this server cannot verify the old one; start a new ticket), or an
      // agreed idle log had no winner (slice 3).
      case 'void': return reply.code(409).send({ error: 'ticket-void', reason: res.reason });
      case 'digest': case 'verify': throw new Error('commit asked for the same step twice');
    }
  });

  app.post<{ Params: { id: string } }>(ROUTES.matchCheckpoint.path, small, async (req, reply) => {
    const { proof, device } = await admit(req, reply, checkpointBudget);
    if (!isMatchCheckpoint(req.body)) return reply.code(400).send({ error: 'invalid-checkpoint' });
    if (!TICKET_ID.test(req.params.id)) return reply.code(404).send({ error: 'not-found' });
    const res = await store.checkpoint(proof, device, req.params.id, { tick: req.body.tick, digest: req.body.digest, now: now(), serverVersion, clock: now }, endings);
    switch (res.kind) {
      case 'ok': return reply.code(204).send();
      case 'not-found': return reply.code(404).send({ error: 'not-found' });
      case 'not-online': return reply.code(409).send({ error: 'ticket-not-online' });
      case 'unjoined': return reply.code(409).send({ error: 'ticket-unjoined' });
      case 'closed': return reply.code(409).send({ error: 'ticket-closed' });
      case 'expired': return reply.code(410).send({ error: 'ticket-expired' });
      case 'void': return reply.code(409).send({ error: 'ticket-void' });
      case 'regress': return reply.code(409).send({ error: 'checkpoint-regress' });
      case 'conflict': return reply.code(409).send({ error: 'checkpoint-conflict' });
      case 'past-end': return reply.code(409).send({ error: 'checkpoint-past-end' });
      // Further than the time since the ticket allows: no real client gets there.
      case 'ahead': return reply.code(422).send({ error: 'checkpoint-ahead' });
    }
  });

  // A status read is a write: it voids an open ticket of another version, records the seat's presence on an open online
  // ticket and runs the decision table (the sweep does the same at each `due_at`), so a seat never reads a stale `pending`.
  app.get<{ Params: { id: string } }>(ROUTES.matchStatus.path, { config }, async (req, reply) => {
    const { proof, device } = await admit(req, reply, statusBudget);
    if (!TICKET_ID.test(req.params.id)) return reply.code(404).send({ error: 'not-found' });
    // The time the store read under the lock also derives `expired`, so that answer is final for every later request.
    let at = now();
    const t = await store.status(proof, device, req.params.id, at, serverVersion, endings, () => (at = now()));
    if (!t) return reply.code(404).send({ error: 'not-found' });
    const body = statusOf(t, at);
    return reply.code(200).send('verdict' in body ? { ...body, verdict: await withRating(deps, proof, device, t, body.verdict) } : body);
  });
  return ranked;
}
