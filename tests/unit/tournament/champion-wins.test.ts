import { describe, expect, it } from 'vitest';
import { TOURNAMENT_PLAYERS_MAX, TOURNAMENT_PLAYERS_MIN, type TournamentFormat } from '@wobble/shared/protocol';
import { PODIUM_MIN_WINS, fewestChampionWins, podiumCanMiss, podiumWinsEnough } from '../../../src/config/rules';
import { COLOR_NAMES } from '../../../src/data/colors';
import { seededRng } from '../../../src/sim/rng';
import type { MatchStats } from '../../../src/sim/types';
import { podium } from '../../../src/tournament/bracket';
import { newPlayerStats, newTournament, type Tournament } from '../../../src/tournament/model';
import { nextMatch, recordResult, startRun } from '../../../src/tournament/run';
import { podiumFirst } from '../../../src/profile/tournament-awards';

// #2670: the setup's hint reads `podiumCanMiss`, which rests on `fewestChampionWins` (a formula on the field size) and on the award
// rule `podiumWinsEnough`. Here the formula meets real brackets: for every field the setup can start, the fewest won matches a
// champion ends with are the formula's, and the award is missed in some run exactly where `podiumCanMiss` says so.
const ST: MatchStats = { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] };
const FORMATS: readonly TournamentFormat[] = ['single', 'double'];
/** Every outcome of every match is played up to this field size; above it, every seat as the champion plus seeded coin runs. */
const EXHAUSTIVE_MAX = 7;
const SIZES = Array.from({ length: TOURNAMENT_PLAYERS_MAX - TOURNAMENT_PLAYERS_MIN + 1 }, (_, i) => TOURNAMENT_PLAYERS_MIN + i);
/** Every size up to 16 (each bye shape of the usual fields), then the sizes next to a power of two up to the largest field. */
const PLAYED = SIZES.filter(n => n <= 16 || [17, 31, 32, 33, 63, 64].includes(n));

function lobby(n: number, format: TournamentFormat): Tournament {
  const t = newTournament(format);
  for (let i = 0; i < n; i++) t.players.push({ name: `P${i}`, color: COLOR_NAMES[i % COLOR_NAMES.length]!, device: 'wasd', profileId: `p${i}`, stats: newPlayerStats() });
  return t;
}

/** Plays a whole bracket; `aWins` decides each match from its two seats. */
function finish(n: number, format: TournamentFormat, aWins: (a: number, b: number) => boolean): Tournament {
  const t = lobby(n, format);
  startRun(t, seededRng(n));
  for (let i = 0; nextMatch(t); i++) {
    const m = t.cur!.m;
    recordResult(t, { winIdx: aWins(m.a as number, m.b as number) ? 0 : 1, score: [15, 7], points: [15, 7], sets: [1, 0], setsMode: 1, stats: ST });
    if (i > 400) throw new Error('bracket does not end');
  }
  return t;
}

/** The matches the champion won, counted as the award counts them: two players (a bye is none) and the champion as the winner. */
function championWins(t: Tournament): number {
  const first = podium(t).first!;
  return t.order.filter(m => m.done && m.winner === first && m.a !== null && m.b !== null).length;
}

/** Calls `visit` with the finished tournament of every possible sequence of match outcomes. */
function everyRun(n: number, format: TournamentFormat, visit: (t: Tournament) => void): void {
  const picks: boolean[] = [];
  for (;;) {
    let used = 0;
    visit(finish(n, format, () => { if (used === picks.length) picks.push(false); return picks[used++]!; }));
    picks.length = used;
    while (picks.length > 0 && picks[picks.length - 1]) picks.pop();
    if (picks.length === 0) return;
    picks[picks.length - 1] = true;
  }
}

/** The finished tournaments this test looks at for one field: all of them when small, else each seat winning all its matches and coin runs. */
function runs(n: number, format: TournamentFormat, visit: (t: Tournament) => void): void {
  if (n <= EXHAUSTIVE_MAX) { everyRun(n, format, visit); return; }
  for (let who = 0; who < n; who++) visit(finish(n, format, (a, b) => a === who ? true : b === who ? false : a < b));
  const coin = seededRng(n + 1000);
  for (let i = 0; i < 20; i++) visit(finish(n, format, () => coin.next() < 0.5));
}

describe('fewest won matches of a champion (#2670)', () => {
  it('real brackets reach the formula and never go below it', () => {
    for (const format of FORMATS) for (const n of PLAYED) {
      let fewest = Infinity;
      runs(n, format, t => { fewest = Math.min(fewest, championWins(t)); });
      expect(fewest, `${format} ${n}`).toBe(fewestChampionWins(n, format));
    }
  });

  it('a run without the award exists exactly where podiumCanMiss says so', () => {
    for (const format of FORMATS) for (const n of PLAYED) {
      let missed = false;
      runs(n, format, t => {
        const paid = podiumFirst(t) !== null;
        expect(paid, `${format} ${n}: device award follows the won matches`).toBe(podiumWinsEnough(championWins(t), 0));
        if (!paid) missed = true;
      });
      expect(missed, `${format} ${n}`).toBe(podiumCanMiss(n, format));
    }
  });

  it('only three players in single elimination can miss the award, in every field the setup starts', () => {
    const can = FORMATS.flatMap(format => SIZES.filter(n => podiumCanMiss(n, format)).map(n => `${format} ${n}`));
    expect(PODIUM_MIN_WINS).toBe(2);
    expect(can).toEqual(['single 3']);
  });
});
