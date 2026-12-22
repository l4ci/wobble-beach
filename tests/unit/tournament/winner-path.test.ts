import { describe, expect, it } from 'vitest';
import { winnerPathFits, TOURNAMENT_PLAYERS_MAX, TOURNAMENT_PLAYERS_MIN, type TournamentFormat } from '@wobble/shared/protocol';
import { COLOR_NAMES } from '../../../src/data/colors';
import { seededRng } from '../../../src/sim/rng';
import type { MatchStats } from '../../../src/sim/types';
import { podium } from '../../../src/tournament/bracket';
import { newPlayerStats, newTournament, type Tournament } from '../../../src/tournament/model';
import { nextMatch, recordResult, startRun } from '../../../src/tournament/run';

// The winner-path rule of the server bracket (#1497, `winnerPathFits`) against real brackets: every tournament the client can
// finish must satisfy it (or the podium of an honest winner would be refused), and its bounds must be reached (or the rule is
// looser than the bracket it guards).
const ST: MatchStats = { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] };

const lobby = (n: number, format: TournamentFormat): Tournament => {
  const t = newTournament(format);
  for (let i = 0; i < n; i++) t.players.push({ name: `P${i}`, color: COLOR_NAMES[i % COLOR_NAMES.length]!, device: 'wasd', profileId: `p${i}`, stats: newPlayerStats() });
  return t;
};

interface Script {
  /** How a match of nobody in particular ends: the first side, the second side, or by a seeded coin. */
  others: 'a' | 'b' | 'coin';
  /** The player that wins every match it plays except the `loseAt`-th one (counting its own matches from 0); null: nobody is scripted. */
  who: number | null;
  loseAt: number | null;
}

/** Plays a whole bracket, giving every match a ticket `m<n>`. Answers the finished tournament and the tickets in play order. */
function finish(n: number, format: TournamentFormat, seed: number, script: Script): { tour: Tournament; played: Map<string, { a: number; b: number; winner: number }> } {
  const t = lobby(n, format), coin = seededRng(seed + 1000), played = new Map<string, { a: number; b: number; winner: number }>();
  startRun(t, seededRng(seed));
  t.bracketId = 'br-1';
  let own = 0;
  for (let i = 0; nextMatch(t); i++) {
    const m = t.cur!.m, a = m.a as number, b = m.b as number;
    let aWins: boolean;
    if (script.who !== null && (a === script.who || b === script.who)) {
      const wins = own++ !== script.loseAt;
      aWins = a === script.who ? wins : !wins;
    } else aWins = script.others === 'a' ? true : script.others === 'b' ? false : coin.next() < 0.5;
    m.ticketId = `m${i}`;
    played.set(m.ticketId, { a, b, winner: aWins ? a : b });
    recordResult(t, { winIdx: aWins ? 0 : 1, score: [15, 7], points: [15, 7], sets: [1, 0], setsMode: 1, stats: ST });
    if (i > 200) throw new Error('bracket does not end');
  }
  return { tour: t, played };
}

/** The champion's path of a finished tournament as the rule reads it: did the champion lose the i-th match it played. */
function lostOf(tour: Tournament, played: Map<string, { a: number; b: number; winner: number }>): boolean[] {
  // Read from the bracket itself, not from `podiumClaim`: a champion with one won match has no claim (#2655) but still a path the rule must fit.
  const champion = podium(tour).first!;
  return tour.order.filter(m => m.done && m.a !== null && m.b !== null && (m.a === champion || m.b === champion)).map(m => played.get(m.ticketId!)!.winner !== champion);
}

/** The documented bounds, written out separately from the rule: matches the champion plays. */
function bounds(format: TournamentFormat, n: number): { min: number; max: number } {
  let k = 0;
  while (2 ** k < n) k++;
  const bye = n < 2 ** k ? 1 : 0;
  return format === 'single' ? { min: k - bye, max: k } : { min: k + 1 - bye, max: 2 * k + 1 };
}

/**
 * The bounds the bracket really reaches. They are the rule's bounds except in one place: a double bracket of 2^j + 1 players
 * (5, 9, ...) has a single real first-round match, so the loser of that match skips a losers-bracket round and the champion path
 * stays one match under the rule's `2k + 1`. The rule (and the server) accept that one extra match; no real run reaches it.
 */
function reached(format: TournamentFormat, n: number): { min: number; max: number } {
  const b = bounds(format, n);
  const oneRealFirstRound = format === 'double' && n > 4 && Number.isInteger(Math.log2(n - 1));
  return oneRealFirstRound ? { min: b.min, max: b.max - 1 } : b;
}

const SIZES = Array.from({ length: 14 }, (_, i) => i + 3);   // 3..16, every size of the setup screen's usual range

describe('winnerPathFits against real brackets (#1497)', () => {
  for (const format of ['single', 'double'] as const) {
    it(`${format} elimination: every finished bracket of 3 to 16 players has a champion path the rule accepts, and the bounds are reached`, () => {
      for (const n of SIZES) {
        const seen = { min: Infinity, max: -Infinity }, checked = { runs: 0 };
        const check = (script: Script, seed: number): void => {
          const { tour, played } = finish(n, format, seed, script);
          expect(tour.stage, `${format} ${n}`).toBe('done');
          const lost = lostOf(tour, played);
          expect(winnerPathFits(format, n, lost), `${format} ${n} players, seed ${seed}, script ${JSON.stringify(script)}: lost ${JSON.stringify(lost)}`).toBe(true);
          seen.min = Math.min(seen.min, lost.length); seen.max = Math.max(seen.max, lost.length); checked.runs++;
        };
        // Random winners, and the two extremes: side a or side b always wins.
        for (let seed = 1; seed <= 40; seed++) check({ others: 'coin', who: null, loseAt: null }, seed);
        for (const others of ['a', 'b'] as const) for (let seed = 1; seed <= 6; seed++) check({ others, who: null, loseAt: null }, seed);
        // Every player as the champion, never losing, and (double) losing exactly one of its matches, whichever one that is.
        for (let who = 0; who < n; who++) {
          for (let seed = 1; seed <= 3; seed++) {
            check({ others: 'coin', who, loseAt: null }, seed);
            if (format === 'double') for (let loseAt = 0; loseAt <= 2 * Math.ceil(Math.log2(n)) + 1; loseAt++) check({ others: 'coin', who, loseAt }, seed);
          }
        }
        expect(checked.runs).toBeGreaterThan(50);
        expect(seen, `${format} ${n} players: the shortest and the longest champion path met`).toEqual(reached(format, n));
      }
    });
  }

  it('refuses what no bracket produces: a loss in single elimination, two losses or a lost last match in double, a path out of the bounds', () => {
    expect(winnerPathFits('single', 4, [false, false])).toBe(true);
    expect(winnerPathFits('single', 4, [true, false])).toBe(false);
    expect(winnerPathFits('single', 4, [false])).toBe(false);
    expect(winnerPathFits('single', 4, [false, false, false])).toBe(false);
    expect(winnerPathFits('single', 3, [false])).toBe(true);
    expect(winnerPathFits('single', 3, [false, false])).toBe(true);
    expect(winnerPathFits('single', 3, [])).toBe(false);
    expect(winnerPathFits('double', 4, [false, false, false])).toBe(true);
    expect(winnerPathFits('double', 4, [true, false, false, false, false])).toBe(true);
    expect(winnerPathFits('double', 4, [true, true, false, false])).toBe(false);
    expect(winnerPathFits('double', 4, [false, false, true])).toBe(false);
    expect(winnerPathFits('double', 4, [false, false])).toBe(false);
    expect(winnerPathFits('double', 4, Array(6).fill(false))).toBe(false);
    expect(winnerPathFits('double', 4, [])).toBe(false);
    expect(winnerPathFits('single', TOURNAMENT_PLAYERS_MIN - 1, [false])).toBe(false);
    expect(winnerPathFits('single', TOURNAMENT_PLAYERS_MAX + 1, [false])).toBe(false);
    expect(winnerPathFits('single', 64, Array(6).fill(false))).toBe(true);
    expect(winnerPathFits('single', 64, Array(7).fill(false))).toBe(false);
  });
});
