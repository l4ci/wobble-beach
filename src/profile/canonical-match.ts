import { customDiffers, customOn, effSets, effTarget, targetScore, type GameMode, type RuleInputs } from '../config/rules';
import type { SeasonId } from '../config/sky';
import type { ProfileStats } from '../config/types';
import { checksumMatch } from '../sim/checksum';
import { configFromRules, replayCursor, type FramePair, type InputLog, type ReplayFinish, type ReplayHead } from '../sim/replay';
import type { MatchState, MatchStats, Side } from '../sim/types';
import { fullMatchOf, gameAwards, type Award, type GameResult } from './economy';
import { settleGame, type Settlement } from './settle';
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
export const SIM_VERSION = 1;
export const ECONOMY_VERSION = 1;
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
  const r = p.rules, custom = customOn(r);
  return {
    winner: f.winner, score: f.state.score, sets: f.state.sets, stats: f.stats, maxDeficit: f.state.maxDeficit, playSeconds: f.state.playSeconds,
    level: p.botLevel, mode: p.mode, houseRules: custom && customDiffers(r.custom),
    // Custom hides the speed row, so a stale Turbo choice never counts, local or online
    turbo: !custom && r.turbo, setsMode: p.mode === 'online' ? effSets(r) : r.setsMode,
  };
}

/** The scoring facts `awardFor` pays a finished match on, for both sides. */
export function gameResultOf(f: FinishedMatch, p: PlayedMatch): Omit<GameResult, 'side'> {
  const r = p.rules;
  return {
    winner: f.winner, sets: f.state.sets, setScores: f.state.setScores, smashes: f.stats.smashes, mode: p.mode, botLevel: p.botLevel,
    target: targetScore(!customOn(r) && r.turbo), pointsToWin: effTarget(r),
  };
}

/** A re-simulated log. `finish` is null when the log ends before a game over; then nothing is paid. */
export interface CanonicalOutcome {
  version: string;
  /** Frames stepped: up to and including the game-over tick, else the whole log. */
  ticks: number;
  checksum: number;
  state: MatchState;
  finish: null | {
    winner: Side;
    result: Omit<MatchResult, 'hour'>;
    /** Base awards before the reward streak, per side (both sides hold a profile, neither idle). */
    awards: [Award | null, Award | null];
    /** Whether the rules are a full match (a short custom match pays scaled and leaves the streak alone). */
    full: boolean;
  };
}

function outcomeOf(head: ReplayHead, { state, ticks, winner }: ReplayFinish): CanonicalOutcome {
  const outcome = { version: CANONICAL_VERSION, ticks, checksum: checksumMatch(state), state };
  if (winner === null) return { ...outcome, finish: null };
  // The bot level the client pays on is the level its match config ran: the replay derives it the same way.
  const played: PlayedMatch = { mode: head.rules.mode, rules: head.rules, botLevel: configFromRules(head.rules).level };
  const f: FinishedMatch = { winner, state, stats: state.stats };
  return { ...outcome, finish: { winner, result: matchResultOf(f, played), awards: gameAwards(gameResultOf(f, played), [true, true]), full: fullMatchOf(head.rules) } };
}
/** A re-simulation stepped in budgeted chunks; `advance` returns the outcome once the first game over happened or the frames ran out. */
export interface Resimulation { advance(budget: number): CanonicalOutcome | null }
/** Starts playing `frames` on `head` up to the first game over; the same derivation as `resimulate`, but steppable. */
export function startResimulation(head: ReplayHead, frames: Iterator<FramePair>): Resimulation {
  const cursor = replayCursor(head, frames);
  let outcome: CanonicalOutcome | null = null;
  return {
    advance(budget) {
      if (outcome) return outcome;
      const finish = cursor.advance(budget);
      return finish && (outcome = outcomeOf(head, finish));
    },
  };
}
/** Plays `log` up to its first game over and derives the result and the base awards from the end state. */
export function resimulate(log: InputLog): CanonicalOutcome {
  return startResimulation(log, log.frames[Symbol.iterator]()).advance(Infinity)!;
}
export interface SettleContext { hour: number; inventory: string[]; seasons?: readonly SeasonId[]; name?: string }

/**
 * Settles one side of a re-simulated finish into `st` (mutated) as the client does after a played game; null when nothing is
 * settled: no finish, or bot vs bot, which the client never settles (`recordProfileGame` only counts watch time).
 */
export function settleSide(st: ProfileStats, outcome: CanonicalOutcome, side: Side, ctx: SettleContext): Settlement | null {
  const f = outcome.finish, base = f?.awards[side];
  if (!f || !base || f.result.mode === 'bots') return null;
  return settleGame(st, { kind: 'game', name: ctx.name ?? '', side, result: f.result, base, full: f.full }, { hour: ctx.hour, inventory: ctx.inventory, seasons: ctx.seasons ?? [] });
}

export { newProfileStats } from './model';
