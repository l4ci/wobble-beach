import { customDiffers, customOn, effSets, targetScore, type GameMode, type RuleInputs } from '../config/rules';
import { offRecordRules, type RunRules } from '../config/run-bonuses';
import type { SeasonId } from '../config/sky';
import { teamRivals } from '../config/team';
import type { ProfileStats } from '../config/types';
import { evidenceOf, type AfkEvidence } from '../sim/afk-decision';
import { checksumMatch } from '../sim/checksum';
import { createIntent, hasIntent, intentional } from '../sim/input-intent';
import { configFromRules, replayCursor, type InputLog, type PlaceFrames, type ReplayFinish, type ReplayHead, type ReplayRules } from '../sim/replay';
import type { MatchState, MatchStats, PlaceCounts, Side } from '../sim/types';
import { SIM_VERSION } from '../sim/version';
import { fullMatchOf, gameAwards, giveUpBase, payTerms, type Award, type EarlyEnd, type GameResult } from './economy';
import { atSetBreak, matchPoints, settleEarlyEnd, settleGame, type Settlement } from './settle';
import { seatView } from './seat-view';
import type { MatchResult } from './stats';

/**
 * The canonical match boundary (#1078): the one derivation from a match's input log to its end state and its rewards. The client's
 * settlement (`app/profile-service.ts`) and the server's re-simulation (through `@wobble/shared/match`) both use it. Browser-free and
 * without a clock: the caller passes the hour.
 *
 * Bump `SIM_VERSION` when a recorded log can replay differently (any change to `src/sim` behaviour or to the rule inputs it reads),
 * `ECONOMY_VERSION` when the same finished match can pay differently (rates, streaks, level rewards, settlement). A server ticket pins
 * `CANONICAL_VERSION`; the conformance fixtures in `tests/fixtures/conformance` are recorded under it and fail under any other.
 */
export { SIM_VERSION } from '../sim/version';
export const ECONOMY_VERSION = 5; // 5: the leaving seat of an online departure is paid for its points (#2411); 4: level hats at 5/15/25/35, double level gold from 45 (#2324)
export const CANONICAL_VERSION = `sim-${SIM_VERSION}.economy-${ECONOMY_VERSION}`;

/** How a match was played: its mode, its effective rule inputs and the bot level of its config. */
export interface PlayedMatch { mode: GameMode; rules: RuleInputs; botLevel: number }

/** A finished match: the state of its game-over tick, the winner and the match stats handed over with it. */
export interface FinishedMatch {
  winner: Side;
  state: Pick<MatchState, 'score' | 'sets' | 'setScores' | 'maxDeficit' | 'playSeconds'>;
  stats: MatchStats;
}

/** The stats record of a finished match, without the local hour. */
export function matchResultOf(f: FinishedMatch, p: PlayedMatch): Omit<MatchResult, 'hour'> {
  const r = p.rules, custom = customOn(r), rivals = teamRivals(r.team);
  return {
    winner: f.winner, score: f.state.score, points: matchPoints(f.state), sets: f.state.sets, stats: f.stats, maxDeficit: f.state.maxDeficit, playSeconds: f.state.playSeconds,
    level: p.botLevel, mode: p.mode, houseRules: custom && customDiffers(r.custom),
    // Custom hides the speed row, so a stale Turbo choice never counts, local or online
    turbo: !custom && r.turbo, setsMode: effSets(r), ...(rivals && { rivals }),
  };
}

/** The mode a match pays by: a team match against two bots pays as a bot match (#3327), also when two people play it together. */
export const payModeOf = ({ mode, rules }: Pick<PlayedMatch, 'mode' | 'rules'>): GameMode => teamRivals(rules.team) === 'bots' ? 'bot' : mode;

/** The scoring facts `awardFor` pays a finished match on, for both sides. */
export function gameResultOf(f: FinishedMatch, p: PlayedMatch): Omit<GameResult, 'side'> {
  const r = p.rules;
  return {
    winner: f.winner, sets: f.state.sets, setScores: f.state.setScores, smashes: f.stats.smashes, mode: payModeOf(p), botLevel: p.botLevel, ...(r.run && { run: r.run }),
    target: targetScore(!customOn(r) && r.turbo), ...payTerms(r, f.state.setScores),
  };
}

/**
 * Who played, read from the frames stepped: `seen` = the side sent any input (`hasIntent`, the local two-player idle rule),
 * `lastActive` = the frame index of the side's last intentional input under the online AFK rule (`intentional`), null = none.
 */
export interface Activity { seen: [boolean, boolean]; lastActive: [number | null, number | null] }
/** The state after exactly `tick` frames, kept so a server can compare it with a checkpoint claimed for that tick. */
export interface Mark {
  tick: number;
  checksum: number;
  evidence: AfkEvidence;
  smashes: [number, number];
  playSeconds: number;
  /** Activity up to this tick. */
  lastActive: [number | null, number | null];
}

/** A re-simulated log. `finish` is null when the log ends before a game over; then nothing is paid. */
export interface CanonicalOutcome {
  version: string;
  /** Frames stepped: up to and including the game-over tick, else the whole log. */
  ticks: number;
  checksum: number;
  state: MatchState;
  activity: Activity;
  /** One entry per requested mark tick the re-simulation reached, in tick order. */
  marks: Mark[];
  /** With `every` > 0: the state checksum after every `every`-th tick reached (index k = tick (k + 1) × every); else empty. */
  trail: number[];
  /** With `every` > 0: the state after each tick that changed won sets, the running score or the finished sets; else empty. */
  events: Mark[];
  finish: null | {
    winner: Side;
    result: Omit<MatchResult, 'hour'>;
    /** Base awards before streak and weekend boosts, per side; null for nobody, NONE for an idle side of local two-player. */
    awards: [Award | null, Award | null];
    /** Whether the rules are a full match (a short custom match pays scaled and leaves the streak alone). */
    full: boolean;
  };
}

function outcomeOf(head: ReplayHead, { state, ticks, winner }: ReplayFinish, activity: Activity, marks: Mark[], trail: number[], events: Mark[]): CanonicalOutcome {
  const outcome = { version: CANONICAL_VERSION, ticks, checksum: checksumMatch(state), state, activity: copyActivity(activity), marks, trail, events };
  if (winner === null) return { ...outcome, finish: null };
  // The bot level the client pays on is the level its match config ran: the replay derives it the same way.
  const played: PlayedMatch = { mode: head.rules.mode, rules: head.rules, botLevel: configFromRules(head.rules).level };
  const f: FinishedMatch = { winner, state, stats: state.stats };
  const idle = idleSides(head.rules, activity);
  return { ...outcome, finish: { winner, result: matchResultOf(f, played), awards: gameAwards(gameResultOf(f, played), [true, true], idle), full: fullMatchOf(head.rules) } };
}
/** Local two-player: a side that never sent input earns nothing, as the client settles it (#1048, profile-service `recordProfileGame`). Not in a team match: every finished one counts (#3327). */
export function idleSides({ mode, team }: Pick<RuleInputs, 'mode' | 'team'>, activity: Pick<Activity, 'seen'>): [boolean, boolean] {
  return mode === '2p' && !team ? [!activity.seen[0], !activity.seen[1]] : [false, false];
}
const copyActivity = (a: Activity): Activity => ({ seen: [a.seen[0], a.seen[1]], lastActive: [a.lastActive[0], a.lastActive[1]] });
const markOf = (state: MatchState, tick: number, a: Activity): Mark => ({
  tick, checksum: checksumMatch(state), evidence: evidenceOf(state), smashes: [state.stats.smashes[0], state.stats.smashes[1]],
  playSeconds: state.playSeconds, lastActive: [a.lastActive[0], a.lastActive[1]],
});

/** A re-simulation stepped in budgeted chunks; `advance` returns the outcome once the first game over happened or the frames ran out. */
export interface Resimulation { advance(budget: number): CanonicalOutcome | null }
/**
 * Starts playing `frames` on `head` up to the first game over; the same derivation as `resimulate`, but steppable. `marks`
 * are ticks at which the state is kept (`CanonicalOutcome.marks`); a mark past the finish is never reached. `every` > 0 also
 * keeps the checksum trail and the score events (`trail`, `events`): what a server compares later confirmations with (#1078).
 */
export function startResimulation(head: ReplayHead, frames: Iterator<PlaceFrames>, marks: readonly number[] = [], every = 0): Resimulation {
  const activity: Activity = { seen: [false, false], lastActive: [null, null] }, intent = createIntent();
  let index = 0;
  const watched: Iterator<PlaceFrames> = {
    next() {
      const n = frames.next();
      if (n.done) return n;
      for (const side of [0, 1] as const) {
        const f = n.value[side];
        if (hasIntent(f)) activity.seen[side] = true;
        if (intentional(intent, side, f)) activity.lastActive[side] = index;
      }
      index++;
      return n;
    },
  };
  const cursor = replayCursor(head, watched);
  const pending = [...new Set(marks)].filter(t => Number.isInteger(t) && t >= 0).sort((a, b) => a - b), kept: Mark[] = [];
  const keep = (): void => { while (pending.length > 0 && pending[0] === cursor.ticks) { kept.push(markOf(cursor.state, cursor.ticks, activity)); pending.shift(); } };
  const trail: number[] = [], events: Mark[] = [];
  const scoreKey = (m: MatchState): string => `${m.sets[0]},${m.sets[1]},${m.score[0]},${m.score[1]},${m.setScores.length}`;
  let lastKey = scoreKey(cursor.state);
  const observe = (): void => {
    if (every <= 0 || cursor.ticks === 0) return;
    if (cursor.ticks % every === 0) trail.push(checksumMatch(cursor.state) >>> 0);
    const key = scoreKey(cursor.state);
    if (key !== lastKey) { events.push(markOf(cursor.state, cursor.ticks, activity)); lastKey = key; }
  };
  let outcome: CanonicalOutcome | null = null;
  return {
    advance(budget) {
      if (outcome) return outcome;
      keep();
      let left = budget;
      while (left > 0) {
        // Observing needs every tick; otherwise run up to the next mark in one go.
        const next = pending[0], step = every > 0 ? 1 : next === undefined ? left : Math.min(left, next - cursor.ticks);
        const before = cursor.ticks, finish = cursor.advance(step);
        left -= cursor.ticks - before;
        if (cursor.ticks !== before) observe();
        if (finish) { keep(); return (outcome = outcomeOf(head, finish, activity, kept, trail, events)); }
        keep();
        if (cursor.ticks === before) break;
      }
      return null;
    },
  };
}
/** Plays `log` up to its first game over and derives the result and the base awards from the end state. */
export function resimulate(log: InputLog<PlaceFrames>): CanonicalOutcome {
  return startResimulation(log, log.frames[Symbol.iterator]()).advance(Infinity)!;
}
export interface SettleContext { hour: number; inventory: string[]; seasons?: readonly SeasonId[]; name?: string; weekendFactor?: number; firstWinGold?: boolean; offRecord?: boolean; run?: RunRules }

/**
 * Settles one side of a re-simulated finish into `st` (mutated) as the client does after a played game; null when nothing is
 * settled: no finish, or bot vs bot, which the client never settles (`recordProfileGame` only counts watch time).
 */
export function settleSide(st: ProfileStats, outcome: CanonicalOutcome, side: Side, ctx: SettleContext): Settlement | null {
  const f = outcome.finish, base = f?.awards[side];
  if (!f || !base || f.result.mode === 'bots') return null;
  return settleGame(st, { kind: 'game', name: ctx.name ?? '', side, result: f.result, base, full: f.full }, ctx);
}

/**
 * What a server keeps of a settled ticket (`VerifiedResult` of `@wobble/shared`), as the settlement reads it: the end state's
 * score and the online ending (none or `one-receipt`: played to the end; `afk`: agreed idle end; `departure`: a seat left).
 */
export interface VerifiedFacts {
  winner: Side;
  score: readonly [number, number];
  sets: readonly [number, number];
  setScores: readonly (readonly [number, number])[];
  smashes: readonly [number, number];
  /** The achievement facts of the end state (#2937); absent reads 0, so a caller that counts clean wins checks `faults` itself. */
  longest?: number;
  deficits?: readonly [number, number];
  faults?: readonly [number, number];
  /** A team match (#3327): touches and smashes of each place, of which the seat's player has their own. */
  places?: PlaceCounts;
  playSeconds: number;
  ending?: 'one-receipt' | 'afk' | 'departure' | 'giveup';
  /** With `giveup`: the side that gave up, null for two players on one device (`VerifiedResult.giver`). */
  giver?: Side | null;
}

/**
 * Settles the player on `seat` of a server-verified result (`seatView`: in a team match the seat is not the side, #3327) into `st` (mutated) with the client's rules: a finished match like `settleSide`,
 * an AFK or departure end with `settleEarlyEnd` (the client's rule). `idle` is the local two-player rule (`idleSides`) when the
 * caller re-simulated the log. The stats counters it passes on are the smashes, the longest rally and the faults; the
 * economy fields (gold, XP, reward streak, reward level) come out as the client's. Null when nothing is settled (bot vs bot).
 */
export function settleVerified(st: ProfileStats, verified: VerifiedFacts, rules: ReplayRules, seat: Side, ctx: SettleContext & { idle?: readonly [boolean, boolean] }): Settlement | null {
  if (rules.mode === 'bots') return null;
  const { side, result: v } = seatView(verified, rules, seat);
  const full = fullMatchOf(rules), name = ctx.name ?? '', settle = { ...ctx, offRecord: offRecordRules(rules), run: rules.run };
  const stats: MatchStats = { longest: v.longest ?? 0, rally: 0, smashes: [v.smashes[0], v.smashes[1]], faults: [v.faults?.[0] ?? 0, v.faults?.[1] ?? 0], touches: [0, 0] };
  const end = { sets: v.sets, setScores: v.setScores, score: v.score, smashes: v.smashes };
  if (v.ending === 'afk' || v.ending === 'departure') {
    return settleEarlyEnd(st, { kind: v.ending, name, side, winner: v.winner, end, rules, stats, playSeconds: v.playSeconds, receiptId: '' }, settle);
  }
  const played: PlayedMatch = { mode: rules.mode, rules, botLevel: configFromRules(rules).level };
  if (v.ending === 'giveup') return settleGiveUp(st, v, played, side, name, stats, end, ctx.idle?.[side] ?? false, settle);
  const f: FinishedMatch = {
    winner: v.winner, stats,
    state: { score: [v.score[0], v.score[1]], sets: [v.sets[0], v.sets[1]], setScores: v.setScores.map(p => [p[0], p[1]] as [number, number]), maxDeficit: [v.deficits?.[0] ?? 0, v.deficits?.[1] ?? 0], playSeconds: v.playSeconds },
  };
  const base = gameAwards(gameResultOf(f, played), [true, true], ctx.idle ?? [false, false])[side]!;
  return settleGame(st, { kind: 'game', name, side, result: matchResultOf(f, played), base, full }, settle);
}

export { newProfileStats } from './model';

/**
 * One side of a local give-up (#2410) with the client's rule (`givenUpSeats` in `app/profile-service.ts`): each side, the giver and the
 * one that stays (in a tournament too), gets the reward for its own points played (`giveUpBase`, nothing for an `idle` side). The open set is read as 0-0 during a set break. Only a bot match counts in the statistics.
 */
function settleGiveUp(st: ProfileStats, v: VerifiedFacts, played: PlayedMatch, side: Side, name: string, stats: MatchStats, end: EarlyEnd, idle: boolean, ctx: SettleContext): Settlement | null {
  const giver = v.giver ?? null, winner: Side = giver === 1 ? 0 : 1, rules = played.rules;
  const open: readonly [number, number] = atSetBreak(end) ? [0, 0] : end.score;
  const base: Award = idle ? { gold: 0, xp: 0 }
    : giveUpBase(end, side, rules, payModeOf(played), played.botLevel, open);
  const f: FinishedMatch = {
    winner, stats,
    state: { score: [v.score[0], v.score[1]], sets: [v.sets[0], v.sets[1]], setScores: v.setScores.map(p => [p[0], p[1]] as [number, number]), maxDeficit: [0, 0], playSeconds: v.playSeconds },
  };
  return settleGame(st, { kind: 'giveup', name, side, giver, result: matchResultOf(f, played), base, full: fullMatchOf(rules), counted: played.mode === 'bot' }, ctx);
}
