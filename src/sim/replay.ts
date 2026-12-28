import { CLASSIC_PAIR, type BotPersonalityId } from '../config/bot-personality';
import { DIFF } from '../config/difficulty';
import * as R from '../config/rules';
import { runConfig } from '../config/run-bonuses';
import { movesOf } from './moves-port';
import { teamOf } from './tower-port';
import { newMatchState, restartMatch, stepMatch } from './match';
import { seededRng, type SeededRng } from './rng';
import type { InputFrame, MatchConfig, MatchState, PerPlace, Side } from './types';

/**
 * `personality`: the bot personality per side (#1724); a replay or ticket from before it has none and plays `classic`.
 * `simVersion`: historic countdown (#1889), bot (#2158) and net behaviour (#2323). Raw logs default to current; decodeReplay normalizes old stored docs to 4.
 * `moves`: the playtest moves (#2982), version 1 or the numbers of the match (#3063); absent in every other match.
 */
export interface ReplayRules extends R.RuleInputs { simVersion?: number; level?: number; ballR?: number; maxTouches?: number; personality?: [BotPersonalityId, BotPersonalityId] }

/** A match as data: everything `replayMatch` needs to reproduce it bit for bit. */
export interface InputLog<F extends PlaceFrames = FramePair> {
  seed: number;
  /** Scene frame at match start; local rematches retain the running scene clock. */
  initialFrame?: number;
  rules: ReplayRules;
  frames: ReadonlyArray<F>;
}

/** The one MatchConfig builder: replays and live play (`matchConfig()` in game/match-rules.ts) both derive from it. ballR/maxTouches as recorded. */
export function configFromRules(r: ReplayRules, names: [string, string] = ['P1', 'P2']): MatchConfig {
  if (r.run && !R.runRulesFit(r)) throw new Error('a run match has no other rules');
  if (r.team && !r.moves) throw new Error('a team match needs the moves');
  const isBot = (i: number) => r.mode === 'bots' || (r.mode === 'bot' && i === 1);
  const pair = r.personality ?? CLASSIC_PAIR;
  return {
    simVersion: r.simVersion,
    mode: r.mode, level: r.level ?? 1,
    setBreakTicks: R.setBreakTicks(r), targetScore: R.effTarget(r), sets: R.effSets(r), deuce: R.effDeuce(r), gravityK: R.gravK(r),
    ballR: r.ballR ?? R.effBallR(r), maxTouches: r.maxTouches ?? R.effMaxTouches(r),
    netTop: R.netTop(r), bounceK: R.bounceK(r), blobK: R.blobK(r), timeLimit: R.timeLimitTicks(r), catchUp: R.catchUpOn(r), speedUp: R.speedUpOn(r), jumpK: R.jumpK(r),
    isBot: r.team ? [...r.team.bots] : [isBot(0), isBot(1)], difficulty: DIFF, names, personality: r.team ? [...pair, ...pair] : r.personality ? [r.personality[0], r.personality[1]] : CLASSIC_PAIR,
    ...(r.moves ? { moves: movesOf(r.moves) } : {}), ...(r.run ? { run: runConfig(r.run) } : {}), ...(r.team ? { team: teamOf(r.team.v) } : {}),
  };
}

function startReplay(log: ReplayHead): { m: MatchState; cfg: MatchConfig; rng: SeededRng } {
  const cfg = configFromRules(log.rules);
  const rng = seededRng(log.seed);
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  m.frame = log.initialFrame ?? 0;
  restartMatch(m, cfg, rng);
  return { m, cfg, rng };
}

/** Plays the first `upTo` frames of `log` from a fresh match. */
export function replayMatch(log: InputLog<PlaceFrames>, upTo: number = log.frames.length): MatchState {
  const { m, cfg, rng } = startReplay(log);
  for (const frame of log.frames.slice(0, upTo)) stepMatch(m, cfg, frame, rng);
  return m;
}

/** A log played up to its first `gameOver`: the state of that tick, the frames consumed and the winner; `winner` is null when the log ends first. */
export interface ReplayFinish { state: MatchState; ticks: number; winner: Side | null }

/** One tick of input for both sides. */
export type FramePair = readonly [InputFrame, InputFrame];
/** One tick of input for both sides, or for the four places of a team match (#3000). */
export type PlaceFrames = Readonly<PerPlace<InputFrame>>;
/** A log without its frames: what a cursor needs besides the frame source. */
export type ReplayHead = Omit<InputLog, 'frames'>;

/** A replay stepped in budgeted chunks. `state` is live and moves with each `advance`. */
export interface ReplayCursor {
  readonly state: MatchState;
  /** The match's random source at the tick reached: a continued live match plays on with exactly this object (#2407). */
  readonly rng: SeededRng;
  /** Frames stepped so far. */
  readonly ticks: number;
  /** Steps at most `budget` more frames; the finish once the first game over happened or the frames ran out, else null. Never steps past a finish. */
  advance(budget: number): ReplayFinish | null;
}

export function replayCursor(head: ReplayHead, frames: Iterator<PlaceFrames>): ReplayCursor {
  const { m, cfg, rng } = startReplay(head);
  let ticks = 0, done: ReplayFinish | null = null;
  return {
    get state() { return m; },
    get rng() { return rng; },
    get ticks() { return ticks; },
    advance(budget) {
      if (done) return done;
      for (let left = budget; left > 0; left--) {
        const next = frames.next();
        if (next.done) return (done = { state: m, ticks, winner: null });
        ticks++;
        const over = stepMatch(m, cfg, next.value, rng).find(e => e.kind === 'gameOver');
        if (over) return (done = { state: m, ticks, winner: over.winner });
      }
      return null;
    },
  };
}

/** Plays `log` until the first game over and stops in that tick; frames after it are never stepped. */
export function replayToFinish(log: InputLog<PlaceFrames>): ReplayFinish {
  return replayCursor(log, log.frames[Symbol.iterator]()).advance(Infinity)!;
}
