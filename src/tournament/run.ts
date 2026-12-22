import { fallbackColor, type ColorName } from '../data/colors';
import type { Rng } from '../sim/rng';
import type { MatchStats } from '../sim/types';
import type { Device } from '../config/types';
import { CUSTOM_DEFAULT, type CustomRules } from '../config/rules';
import { buildBracket, nextMatch as upcomingMatch, resolveBracket, tourRandomColors, type ColorPoolOf } from './bracket';
import type { CurrentMatch, Tournament } from './model';

/**
 * Tournament run: the lifecycle around the bracket maths (start, record result, next match, per-match params).
 * Pure over the `tour` state; screens and the session call this instead of touching `tour.cur` / `buildBracket`.
 */

export interface MatchResult {
  /** 0 = side a of the current match won, 1 = side b. */
  winIdx: 0 | 1;
  /** The score of the last set, for the result text. */
  score: [number, number];
  /** The points of all sets, per side. */
  points: readonly [number, number];
  sets: [number, number];
  /** Best-of-N sets setting; > 1 shows set score in the result text. */
  setsMode: number;
  stats: MatchStats;
  /** The match ended by the other player's give-up (#2410): the winner advances, the match is flagged `Match.givenUp`. */
  givenUp?: boolean;
}

/** What the next game needs from the current match: blob colours and input devices per side. */
export interface MatchParams { colors: [ColorName, ColorName]; devices: [Device, Device] }

/**
 * Starts a run: seeds a fresh bracket for the current players, resets all stats and takes a copy of the Custom rules (#1667),
 * so every match of the run plays by them even when the shared rule set changes meanwhile. Standard unless given.
 */
export function startRun(tour: Tournament, rng: Rng, rules: CustomRules = CUSTOM_DEFAULT): void { tour.rules = { ...rules }; buildBracket(tour, rng); }
/** The rematch: a fresh bracket for the same players, with the rules the run started with. */
export function restartRun(tour: Tournament, rng: Rng): void { buildBracket(tour, rng); }

/** Makes the upcoming bracket match the current one (`tour.cur`); null (and `cur` cleared) when none is left. */
export function nextMatch(tour: Tournament): CurrentMatch | null {
  const m = upcomingMatch(tour);
  tour.cur = m ? { a: tour.players[m.a as number], b: tour.players[m.b as number], m } : null;
  return tour.cur;
}

/**
 * Colours and devices for the game of the current match. When some entrant has no unique colour, each game
 * draws side a from a's pool and side b from b's pool without a's colour (from `rng`), written back so
 * bracket and display agree.
 */
export function matchParams(tour: Tournament, rng: Rng, poolOf: ColorPoolOf): MatchParams {
  const m = tour.cur!;
  if (tourRandomColors(tour.players, poolOf)) {
    const draw = (pool: readonly ColorName[]) => pool[Math.min(pool.length - 1, Math.floor(rng.next() * pool.length))];
    // empty pool (the opponent holds the only colour): a keeps the colour, b takes the first other one in `FALLBACK_ORDER`, never `undefined` and never a's colour.
    const poolA = poolOf(m.a), poolB = poolOf(m.b);
    if (poolA.length) m.a.color = draw(poolA);
    const free = poolB.filter(k => k !== m.a.color);
    m.b.color = free.length ? draw(free) : fallbackColor([m.a.color])!;
  }
  return { colors: [m.a.color, m.b.color], devices: [m.a.device, m.b.device] };
}

/**
 * Records the finished current match, updates player stats, resolves the bracket.
 * Sets `stage = 'done'` when no match remains; profile bookkeeping is the caller's job.
 */
export function recordResult(tour: Tournament, r: MatchResult): void {
  const m = tour.cur!.m, ids = [m.a, m.b] as number[];
  m.winner = ids[r.winIdx]; m.done = true;
  if (r.givenUp) m.givenUp = true;
  m.score = r.setsMode > 1 ? `${r.sets[0]}:${r.sets[1]} (${r.score[0]}:${r.score[1]})` : `${r.score[0]}:${r.score[1]}`;
  ids.forEach((pid, i) => {
    const st = tour.players[pid].stats;
    st.games++; if (i === r.winIdx) st.wins++;
    st.points += r.points[i]; st.touches += r.stats.touches[i]; st.smashes += r.stats.smashes[i]; st.faults += r.stats.faults[i];
  });
  tour.lastResult = { m, winner: ids[r.winIdx], loser: ids[1 - r.winIdx] };
  resolveBracket(tour);
  if (!upcomingMatch(tour)) tour.stage = 'done';
}
