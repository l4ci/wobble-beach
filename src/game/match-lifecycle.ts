import { CLASSIC_PAIR, type BotPersonalityId } from '../config/bot-personality';
import type { Arena } from '../config/arenas';
import { DEFAULT_BALL, type BallId } from '../data/balls';
import type { Daytime } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import type { GameAwardView } from '../profile/economy';
import type { ReplayRules } from '../sim/replay';
import type { Phase, Side } from '../sim/types';
import type { LocalRecord } from './local-record';
import type { ResumeCountdown } from './resume-countdown';
import type { Session } from './state';

/**
 * Every field of the session that belongs to one match: none may survive into the next. `freshMatchFields` is the one definition of
 * their start values; every start path (local, online, continued) begins with `beginMatch`, so a field added here starts fresh there.
 */
export interface MatchFields {
  /**
   * The rules a continued match plays by (#2407): the stored ones of the match, never the live settings, which may have changed since
   * the match started. Set by `adoptOpenMatch`; null in every other match.
   */
  resumedRules: ReplayRules | null;
  /** The seasons a continued match started in (#2950), as its replay keeps them; set with `resumedRules`. */
  resumedSeasons: readonly SeasonId[] | null;
  /** The record of the local match on court (random source, replay, ticket log); null between matches and online. */
  record: LocalRecord | null;
  /** Per side: any input frame with intent since the match began (local play only). A side that never shows one is idle (#1048). */
  inputSeen: [boolean, boolean];
  /** The concrete personality pair of the running (or last) local match (#1724), set at its start; never `random`. */
  personality: readonly [BotPersonalityId, BotPersonalityId];
  /** Economy multiplier captured at this match start, independent of later clock changes. */
  weekendFactor: number;
  /** Active rally seconds already credited to the bot-match viewer. */
  botWatchRecordedSeconds: number;
  /** Player level per side, from the side's profile; null = guest or bot. Not saved. */
  playerLevels: [number | null, number | null];
  /** Country code per side, captured like `playerLevels`; null = guest or bot. Not saved. */
  playerCountries: [string | null, string | null];
  /** Match-start equipment in canonical side order; never simulation state. */
  ballBySide: [BallId, BallId];
  /** Award of the last game per side for the game-over overlay; null = side without profile/award. A NEW tuple per game (reference comparison). Not saved. */
  lastAwards: [GameAwardView | null, GameAwardView | null];
  /**
   * The running (or last) local match ended by a give-up (#2410); null otherwise. `giver` is the side that gave up: the human in a
   * bot match, the named player in a tournament, null for two players on one device (nobody wins).
   */
  giveUp: { giver: Side | null } | null;
  /** The phase a local pause holds the match from. */
  pausedFrom: Phase | null;
  /** 3, 2, 1 before a paused match goes on (#2966); null at any other time. Presentation: never part of the match, its replay or a save. */
  resume: ResumeCountdown | null;
  /** A match keeps one arena through every set. Menus and onboarding use the original beach. */
  arena: Arena | undefined;
  /** Time of day of the running set; noon (legacy look) in menu and setup. Not saved. */
  daytime: Daytime;
  /** A single entry means the light is fixed. */
  setDaytimes: Daytime[];
}

/** New objects on every call: a match writes into them. */
export function freshMatchFields(): MatchFields {
  return {
    resumedRules: null, resumedSeasons: null, record: null, inputSeen: [false, false], personality: CLASSIC_PAIR, weekendFactor: 1,
    botWatchRecordedSeconds: 0, playerLevels: [null, null], playerCountries: [null, null], ballBySide: [DEFAULT_BALL, DEFAULT_BALL],
    lastAwards: [null, null], giveUp: null, pausedFrom: null, resume: null, arena: undefined, daytime: 'noon', setDaytimes: ['noon'],
  };
}

/** A new match starts: nothing of the one before is left, and it has an identity of its own. The start path then sets what it brings. */
export function beginMatch(s: Session): void {
  Object.assign(s, freshMatchFields());
  s.matchIdentity++;
}

/**
 * The match is left: what still acts on the court goes back to its start value. What it left behind for the menus (awards, ball,
 * levels) stays until the next `beginMatch`.
 */
export function endMatch(s: Session): void {
  const { resumedRules, resumedSeasons, record, giveUp, resume, arena, daytime, setDaytimes } = freshMatchFields();
  Object.assign(s, { resumedRules, resumedSeasons, record, giveUp, resume, arena, daytime, setDaytimes });
}
