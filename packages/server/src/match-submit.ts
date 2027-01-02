import { RATING_PROVISIONAL_GAMES, MATCH_CHECKPOINT_STRIDE, pickCustomRules, type MatchRejectReason, type MatchSeatRating, type MatchGiveUp, type MatchStoredRules, type MatchSubmission, type MatchTicketRequest, type MatchVerdict, type MatchVoidReason, type VerifiedResult } from '@wobble/shared';
import { DIFF, LIVE_INPUT_BOUNDS, MOVES_STANDARD, ONLINE_LEVEL, TEAM_VERSION, customDiffers, idleSides, isBotPersonality, isMovesRules, isRunRules, inputFrames, PLAIN_INPUT_BOUNDS, peopleSide, pointPlayed, runBotLevel, runPicksFollow, runRulesFit, runStyleAt, runVersion, sameMoves, scanInputBody, type RunBonusId, type CanonicalOutcome, type ReplayHead, type ReplayRules } from '@wobble/shared/match';
import type { AccountProof } from './account-save-store';
import { matchChain, matchDigest } from './match-digest';
import { allowedTicks, encodeTrail, endFactsOf, type EndingLimits } from './match-endings';
import { VerifierBusyError, VerifierTimeoutError, type Verifier } from './match-verifier';
import type { CommitResult, MatchStore, Outcome, StoredTicket } from './match-store';
import type { RatingStore } from './rating';

/**
 * The reading seat's own step in a settled ranked ticket (#1424), from the row its settlement wrote: `rated`, or `unrated` when
 * the result changed no rating (the reason, a held pair, stays in the server log). Undefined for an unranked ticket and for one
 * that kept no step (settled before #1424): the client then shows the step as unknown, never as "no change".
 */
async function seatRating(ratings: Pick<RatingStore, 'change'>, proof: AccountProof, device: string, t: Pick<StoredTicket, 'id' | 'ranked'>): Promise<MatchSeatRating | undefined> {
  if (!t.ranked) return undefined;
  const c = await ratings.change(proof, device, t.id);
  if (!c) return undefined;
  if (c.kind === 'unrated') return c;
  return { kind: 'rated', before: c.games === 1 ? null : c.before, after: c.after, games: c.games, provisional: c.games < RATING_PROVISIONAL_GAMES };
}
/** `v` with the reading seat's `rating` when it is an accepted verdict of a ranked ticket. */
export async function withRating(ratings: Pick<RatingStore, 'change'>, proof: AccountProof, device: string, t: Pick<StoredTicket, 'id' | 'ranked'> | null, v: MatchVerdict): Promise<MatchVerdict> {
  if (v.status !== 'accepted' || !t) return v;
  const rating = await seatRating(ratings, proof, device, t);
  return rating ? { ...v, rating } : v;
}

/**
 * One line per refused result submission (#1469): the ticket id, the submitting seat and the reason only, never an account id,
 * profile id or address. A refused log on an online ticket leaves it open, so `rating-unchanged` alone would miss it.
 */
const logResultRejected = (ticket: string, seat: 0 | 1, reason: MatchRejectReason, log: (line: string) => void = line => console.info(line)): void => {
  log(JSON.stringify({ event: 'result-rejected', ticket, seat, reason }));
};

/**
 * Whether the rules are those of a local match of two against two (#3327): the standard rules and moves, one set, one person in a `bot`
 * match and two to four in a `2p` one. Only the player at `own` can have a profile, and nobody plays an event, a career or a run this way.
 */
function teamRulesFit(req: MatchTicketRequest, custom: MatchStoredRules['custom']): boolean {
  const { team, moves, turbo, setsMode, run } = req.rules;
  if (!team) return true;
  const people = team.bots.filter(b => !b).length;
  return team.v === TEAM_VERSION && team.own !== undefined && !team.bots[team.own] && req.mode === (people === 1 ? 'bot' : '2p') && isMovesRules(moves) && moves !== 1 && sameMoves(moves, MOVES_STANDARD)
    && !turbo && setsMode === 1 && !custom.on && !customDiffers(custom) && run === undefined && !req.event && !req.career && !req.profiles?.[1];
}

/** Rules a client may ask for: every custom field one of the allowed choices, the level a known bot level, each personality a known one. Online forces its level. */
export function storedRules(req: MatchTicketRequest, savedMoves = false): MatchStoredRules | null {
  // A client from before #1691 to #1698 sends no modifier fields: they are the default.
  // A released client may still ask for the Moon gravity of before #2492 (0.55): it plays that value, so the ticket stores it.
  const custom = pickCustomRules(req.rules.custom, true, true);
  if (!custom) return null;
  let level = req.mode === 'online' ? ONLINE_LEVEL : req.level ?? 1;
  if (!Number.isInteger(level) || level < 0 || level >= DIFF.length) return null;
  if (req.mode === 'online') level = ONLINE_LEVEL;
  // A bot personality (#1724) must be one the boundary knows, like the level; none plays `classic`. Online has no bot: not stored.
  const personality = req.mode === 'online' ? undefined : req.personality;
  if (personality && !personality.every(isBotPersonality)) return null;
  // A playtest (#2982) is a match against the bot or online with version 1 of the moves (clients up to 0.38.0) or the standard
  // numbers (#3063) or a set an admin saved (`savedMoves`, #3065). Numbers nobody set are cheating: any other request for moves gets no ticket.
  const { moves, team } = req.rules;
  if (!teamRulesFit(req, custom)) return null;
  if (moves !== undefined && !team && (!isMovesRules(moves) || (moves !== 1 && !savedMoves && !sameMoves(moves, MOVES_STANDARD)) || (req.mode !== 'bot' && req.mode !== 'online'))) return null;
  // A match of a Bonus Run (#2976): the standard rules, one set, against the bot level of its step, for a profile. Anything else gets no ticket.
  const { run } = req.rules;
  if (run !== undefined && !(isRunRules(run) && req.mode === 'bot' && req.profileId !== undefined && moves === undefined && !req.event && !req.career
    && runRulesFit({ mode: 'bot', custom, turbo: req.rules.turbo, setsMode: req.rules.setsMode, run }) && level === runBotLevel(run.step))) return null;
  // A card (#3093) belongs to a named run: the seed says which cards a win offers.
  if (run?.card && req.runSeed === undefined) return null;
  // The run it names (#3118) must offer these bonuses and this rival; its place in the run is the store's check.
  if (run && req.runSeed !== undefined && !(runPicksFollow(req.runSeed, run.step, run.picks as RunBonusId[], run.card) && (personality?.[1] ?? 'classic') === runStyleAt(req.runSeed, run.step))) return null;
  // A client that names its run also knows the rule version of the later matches; an older one names none (#3094).
  if (run?.v === 1 && req.runSeed !== undefined && runVersion(run.step) !== 1) return null;
  return {
    mode: req.mode, turbo: req.rules.turbo, setsMode: req.rules.setsMode, level, ...(personality ? { personality: [personality[0], personality[1]] } : {}),
    custom, ...(moves === undefined ? {} : { moves }), ...(team && { team: { v: team.v, bots: [...team.bots] as const, own: team.own } }), ...(run && { run: { v: run.v, step: run.step, picks: [...run.picks], ...(run.arena && { arena: run.arena }), ...(run.card && { card: run.card }), ...(req.runSeed !== undefined && { seed: req.runSeed }) } }),
  };
}

/** The end state's facts the rally, comeback and clean-win achievements count (#2937). */
const feats = ({ state: s }: CanonicalOutcome): Required<Pick<VerifiedResult, 'longest' | 'deficits' | 'faults'>> =>
  ({ longest: s.stats.longest, deficits: [s.maxDeficit[0], s.maxDeficit[1]], faults: [s.stats.faults[0], s.stats.faults[1]] });

/** What both kinds of result of a local or online log keep of the counts: per side, and per place in a team match (#3327). */
const counts = ({ state: { stats: s } }: CanonicalOutcome): Required<Pick<VerifiedResult, 'smashes' | 'touches'>> & Pick<VerifiedResult, 'places'> => ({
  smashes: [s.smashes[0], s.smashes[1]], touches: [s.touches[0], s.touches[1]], ...(s.places && { places: { touches: [...s.places.touches], smashes: [...s.places.smashes] } }),
});

/** The verified result of a finished log, from the state of its game-over tick. */
function resultOf(t: StoredTicket, o: CanonicalOutcome & { finish: NonNullable<CanonicalOutcome['finish']> }): VerifiedResult {
  const s = o.state;
  return {
    ticketId: t.id, mode: t.mode, version: t.version, winner: o.finish.winner,
    score: [s.score[0], s.score[1]], sets: [s.sets[0], s.sets[1]], setScores: s.setScores.map(p => [p[0], p[1]] as [number, number]),
    ...counts(o), ...feats(o), ticks: o.ticks, playSeconds: s.playSeconds, checksum: o.checksum >>> 0,
  };
}

/**
 * The give-up (#2410) a local ticket settles: the unfinished log with the flag, for the one seat its mode allows (0 in a bot match,
 * 0 or 1 in a tournament, nobody for two players on one device; in a team match the side all people stand on, nobody with people on both, #3327). Anything else is no give-up and stays `no-finish`.
 */
const givenUpBy = (t: StoredTicket, g: MatchGiveUp | undefined, o: CanonicalOutcome): MatchGiveUp | null => {
  if (!g) return null;
  // Before the first played point nothing counts (maintainer decision on #2410): the log is refused as any unfinished one is, so no
  // result is stored, no row booked and no game counted. The client never sends it; an old or crafted one gets nothing.
  if (!pointPlayed(o.state)) return null;
  const ok = t.rules.team ? g.seat === peopleSide(t.rules.team.bots) : t.mode === 'bot' ? g.seat === 0 : t.mode === 'tournament' ? g.seat === 0 || g.seat === 1 : t.mode === '2p' && g.seat === null;
  return ok ? g : null;
};
/** The verified result of a give-up: the end state where the log stops, the other side the winner (a placeholder 0 when nobody gave up). */
function giveUpResultOf(t: StoredTicket, o: CanonicalOutcome, g: MatchGiveUp): VerifiedResult {
  const s = o.state;
  return {
    ticketId: t.id, mode: t.mode, version: t.version, winner: g.seat === 0 ? 1 : 0,
    score: [s.score[0], s.score[1]], sets: [s.sets[0], s.sets[1]], setScores: s.setScores.map(p => [p[0], p[1]] as [number, number]),
    ...counts(o), ...feats(o), ticks: o.ticks, playSeconds: s.playSeconds, checksum: o.checksum >>> 0,
    ending: 'giveup', giver: g.seat,
  };
}

/**
 * What the re-simulation found, against the claimed length and checksum. A local ticket needs a game over on the last frame.
 * Any log, local or online, may be no longer than the time from the ticket's start (`matchStartOf`: the join of an online ticket, else
 * its issue; the start mark of a local one, #2706) to `at` allows at the ticket's tick rate (design 9.7; #1497 for local tickets: a
 * real client plays a match in wall time, so a log sent right after its match started is a replayed or a made-up one; without
 * the mark the server never saw the match start, so no log counts). `at` is the receipt marker of an online log and the
 * arrival of a local one, never later than the verifier's queue. An online log, finished or not (AFK, departure: slice 3), carries
 * the seat's end as facts (checksum trail, digest chain, score events), for the ticket to be decided later (`match-endings.ts`).
 */
function judge(t: StoredTicket, o: CanonicalOutcome, length: number, checksum: number, at: number, lim: EndingLimits, chain: Buffer | null, giveUp?: MatchGiveUp): Outcome {
  const computed = o.checksum >>> 0;
  const detail = { ticks: o.ticks, claimed: checksum, computed };
  let reason: MatchRejectReason | null = null;
  const given = !o.finish && !chain ? givenUpBy(t, giveUp, o) : null;
  if (!o.finish && !chain && !given) reason = 'no-finish';
  else if (length > allowedTicks(t, at, lim)) reason = 'too-fast';
  else if (o.ticks !== length) reason = 'trailing-frames';
  else if (computed !== checksum) reason = 'checksum';
  if (reason) return { ok: false, reason, detail };
  const result = o.finish ? resultOf(t, { ...o, finish: o.finish }) : given ? giveUpResultOf(t, o, given) : null;
  const end = chain && { at, length, checksum: computed, finished: !!o.finish, end: endFactsOf(o), trail: encodeTrail(o.trail), chain: chain.toString('base64'), events: o.events };
  // Local two-player: the ledger pays a side that never sent input nothing, as the client settles it (#1343).
  return { ok: true, result, end, ...(t.mode === '2p' ? { idle: idleSides(t.rules, o.activity) } : {}) };
}

export type SubmitLogResult =
  | { kind: 'verdict'; verdict: MatchVerdict }
  | { kind: 'not-found' | 'unjoined' | 'used' | 'expired' | 'busy' | 'waits' | 'timeout' | 'invalid-log' }
  | { kind: 'void'; reason: MatchVoidReason };

/**
 * A scanned submission's bounded digest, verification and finished verdict: seat rating on acceptance, seat-only log on rejection.
 * Database waits stay outside verifier slots; each store operation keeps its own transaction and authentication checks.
 */
export async function submitLog(
  deps: { store: Pick<MatchStore, 'commit' | 'read'>; ratings: Pick<RatingStore, 'change'>; verifier: Verifier; digest: typeof matchDigest; endings: EndingLimits; serverVersion: string },
  input: { proof: AccountProof; device: string; id: string; submission: MatchSubmission; /** The log is no log of two places; only a ticket for two against two takes it. */ four?: boolean; receipt: string; arrivedAt: number },
  clock: () => number,
): Promise<SubmitLogResult> {
  const { store, verifier, digest: digestOf, endings, serverVersion } = deps;
  const { proof, device, id, submission: { body, length, checksum, giveUp }, four, receipt, arrivedAt } = input, claim = { length, giveUp: !!giveUp };
  // 2. The ticket row answers every state that needs no log (unknown, foreign, void, unjoined, expired, used without a digest).
  //    On an open online ticket it also stores the receipt marker and presence, before the log waits for the verifier.
  let res: CommitResult = await store.commit(proof, device, id, { digest: null, now: clock(), serverVersion, outcome: null, ...claim, endings, receipt, arrivedAt, clock });
  if (res.kind === 'digest') {
    const { bots } = res, places = bots ? 4 : 2;
    if (bots ? !scanInputBody(body, length, LIVE_INPUT_BOUNDS, places, bots) : four) return { kind: 'invalid-log' };
    // 3. An open ticket of this account, or one where this seat stored a digest (a repeat): digest and re-simulation run
    //    inside the bounded verifier, sharing one compute budget. Database calls never hold a slot.
    try {
      const budget = { spentMs: 0 };
      const digest = await verifier.run(slot => digestOf(id, length, inputFrames(body, length, places), slot.check), budget);
      const step = await store.commit(proof, device, id, { digest, now: clock(), serverVersion, outcome: null, ...claim, endings, receipt, clock });
      if (step.kind !== 'verify') res = step;
      else {
        const t = step.ticket;
        if (t.rules.moves === undefined && !scanInputBody(body, length, PLAIN_INPUT_BOUNDS)) return { kind: 'invalid-log' };   // moves of the playtest (#2982) in a match without them
        const head: ReplayHead & { rules: ReplayRules } = { seed: t.seed, initialFrame: t.initialFrame, rules: t.rules };
        const seat = t.accountId === proof.accountId ? 0 : 1;
        const received = t.mode === 'online' ? t.received[seat].find(m => m.id === receipt)?.at : arrivedAt;
        if (received === undefined) throw new VerifierTimeoutError();
        const outcome = await verifier.run(async slot => {
          // Online: also keep the checksum trail, the digest chain and the score events, the facts later decisions read.
          const simulated = await slot.resimulate(head, body, length, t.mode === 'online' ? MATCH_CHECKPOINT_STRIDE : 0);
          const chain = t.mode === 'online' ? await matchChain(id, length, inputFrames(body, length), MATCH_CHECKPOINT_STRIDE, slot.check) : null;
          return judge(t, simulated, length, checksum, received, endings, chain, giveUp);
        }, budget);
        // 4. Outside the slot, re-check under the row lock (including receipt eviction) and write.
        res = await store.commit(proof, device, id, { digest, now: clock(), serverVersion, ...claim, endings, receipt, clock, outcome });
      }
    } catch (e) {
      // The ticket stays open: an infrastructure limit is retryable.
      if (e instanceof VerifierBusyError) return { kind: 'busy' };
      if (e instanceof VerifierTimeoutError) return { kind: 'timeout' };
      throw e;
    }
  }
  switch (res.kind) {
    case 'receipt-lost': return { kind: 'timeout' };
    case 'digest': case 'verify': throw new Error('commit asked for the same step twice');
    case 'not-found': case 'unjoined': case 'used': case 'expired': case 'waits': return { kind: res.kind };
    case 'void': return res;
    case 'verdict': {
      if (res.verdict.status === 'rejected') {
        const t = await store.read(proof, device, id);
        if (t) logResultRejected(id, t.accountId === proof.accountId ? 0 : 1, res.verdict.reason);
      }
      const verdict = res.verdict.status === 'accepted'
        ? await withRating(deps.ratings, proof, device, await store.read(proof, device, id), res.verdict)
        : res.verdict;
      return { kind: 'verdict', verdict };
    }
  }
}
