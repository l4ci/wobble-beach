import { describe, expect, it } from 'vitest';
import { seededRng } from '../../../src/sim/rng';
import { buildBracket, dedupeTourColors, isEliminated, nextMatch, podium, resolveBracket, roundName, tourRandomColors } from '../../../src/tournament/bracket';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import type { Match, TourFormat, Tournament } from '../../../src/tournament/model';
import { tourRecord } from '../../../src/tournament/record';
import type { MatchStats } from '../../../src/sim/types';

const COLS = ['Orange', 'Blau', 'Grün', 'Pink', 'Gelb', 'Lila', 'Rot', 'Türkis', 'Weiß'] as const;
function make(n: number, format: TourFormat, seed = 1): Tournament {
  const t = newTournament(format);
  for (let i = 0; i < n; i++) t.players.push({ name: 'P' + i, color: COLS[i % COLS.length], device: 'wasd', profileId: null, stats: newPlayerStats() });
  buildBracket(t, seededRng(seed));
  return t;
}
const ST: MatchStats = { longest: 0, rally: 0, smashes: [1, 2], faults: [0, 1], touches: [5, 6] };
/** Plays next match; the lower-index player (side a) wins when aWins. */
function play(t: Tournament, winIdx: 0 | 1 = 0): Match {
  const m = nextMatch(t)!;
  t.cur = { a: t.players[m.a as number], b: t.players[m.b as number], m };
  tourRecord(t, { winIdx, score: winIdx === 0 ? [15, 7] : [7, 15], sets: [1, 0], setsMode: 1, stats: ST });
  return m;
}
function playAll(t: Tournament, winIdx: 0 | 1 = 0) { let g = 0; while (nextMatch(t) && g++ < 100) play(t, winIdx); }

describe('buildBracket', () => {
  it('single 4 players: 2 rounds, 3 matches, plus third place', () => {
    const t = make(4, 'single');
    expect(t.rounds.map(r => r.length)).toEqual([2, 1]);
    expect(t.third).not.toBeNull();
    expect(t.order).toHaveLength(4);
    expect(t.stage).toBe('running');
    expect(new Set(t.rounds[0].flatMap(m => [m.a, m.b]))).toEqual(new Set([0, 1, 2, 3]));
  });
  it('single 5 players: byes in round 1', () => {
    const t = make(5, 'single');
    expect(t.rounds.map(r => r.length)).toEqual([4, 2, 1]);
    const byes = t.rounds[0].filter(m => m.score === 'Freilos');
    expect(byes).toHaveLength(3);
    expect(byes.every(m => m.done && m.winner !== null)).toBe(true);
  });
  it('double 4 players has lb and gf', () => {
    const t = make(4, 'double');
    expect(t.lb.map(r => r.length)).toEqual([1, 1]);
    expect(t.gf).toHaveLength(1);
    expect(t.third).toBeNull();
    expect(t.order.at(-1)).toBe(t.gf[0]);
  });
  it('resets stats on rebuild', () => {
    const t = make(4, 'single');
    playAll(t);
    buildBracket(t, seededRng(2));
    expect(t.players.every(p => p.stats.games === 0)).toBe(true);
    expect(t.lastResult).toBeNull();
  });
  it('pins seeding order for seed 7 (regression guard)', () => {
    const t = make(8, 'single', 7);
    expect(t.rounds[0].map(m => [m.a, m.b])).toMatchInlineSnapshot(`
      [
        [
          4,
          5,
        ],
        [
          6,
          3,
        ],
        [
          2,
          0,
        ],
        [
          1,
          7,
        ],
      ]
    `);
  });
});

describe('resolve / next / record', () => {
  it('resolveBracket advances winners', () => {
    const t = make(4, 'single');
    const m1 = play(t);
    const final = t.rounds[1][0];
    expect([final.a, final.b]).toContain(m1.winner);
    resolveBracket(t);
    expect([final.a, final.b].filter(x => x === undefined)).toHaveLength(1);
  });
  it('nextMatch returns null when finished', () => {
    const t = make(4, 'single');
    playAll(t);
    expect(nextMatch(t)).toBeNull();
    expect(t.stage).toBe('done');
  });
  it('tourRecord accumulates stats and score text', () => {
    const t = make(2, 'single');
    const m = play(t);
    expect(m.score).toBe('15:7');
    const [wa, wb] = [t.players[m.a as number].stats, t.players[m.b as number].stats];
    expect(wa).toEqual({ games: 1, wins: 1, points: 15, touches: 5, smashes: 1, faults: 0 });
    expect(wb).toEqual({ games: 1, wins: 0, points: 7, touches: 6, smashes: 2, faults: 1 });
  });
  it('tourRecord shows set score when best of 3', () => {
    const t = make(2, 'single');
    const m = nextMatch(t)!;
    t.cur = { a: t.players[m.a as number], b: t.players[m.b as number], m };
    tourRecord(t, { winIdx: 1, score: [3, 15], sets: [0, 2], setsMode: 3, stats: ST });
    expect(m.score).toBe('0:2 (3:15)');
    expect(t.lastResult).toEqual({ m, winner: m.b, loser: m.a });
  });
  it('double: loser-side grand final win adds a decider', () => {
    const t = make(2, 'double');
    // 2 players: one WB round, no lb; GF = WB final winner vs its loser
    play(t, 0);
    play(t, 1);
    expect(t.gf.map(g => g.label)).toEqual(['Grand Final', 'Entscheidungsspiel']);
    expect(nextMatch(t)).toBe(t.gf[1]);
  });
});

describe('podium / elimination', () => {
  it('single: winner, finalist, third', () => {
    const t = make(4, 'single');
    playAll(t);
    const p = podium(t);
    expect(p.first).toBe(t.rounds[1][0].winner);
    expect(p.second).not.toBe(p.first);
    expect(p.third).toBe(t.third!.winner);
    expect(new Set([p.first, p.second, p.third]).size).toBe(3);
  });
  it('isEliminated true after two double-elim losses, not one', () => {
    const t = make(4, 'double');
    const m1 = play(t);   // WB1: a wins
    const loser = m1.b as number;
    expect(isEliminated(t, loser)).toBe(false);
    expect(isEliminated(t, m1.a as number)).toBe(false);
    playAll(t);
    const losses = (p: number) => [...t.order, ...t.gf].filter(m => m.done && m.a !== null && m.b !== null && (m.a === p || m.b === p) && m.winner !== p).length;
    for (let p = 0; p < 4; p++) expect(isEliminated(t, p)).toBe(losses(p) >= 2);
    expect(isEliminated(t, podium(t).first!)).toBe(false);
  });
  it('single: eliminated after one loss', () => {
    const t = make(4, 'single');
    const m = play(t);
    expect(isEliminated(t, m.b as number)).toBe(true);
    expect(isEliminated(t, m.a as number)).toBe(false);
  });
});

describe('roundName', () => {
  it('names last rounds', () => {
    expect(roundName(2, 3)).toBe('Finale');
    expect(roundName(1, 3)).toBe('Halbfinale');
    expect(roundName(0, 3)).toBe('Viertelfinale');
    expect(roundName(0, 4)).toBe('Runde 1');
  });
});

describe('colors', () => {
  it('dedupe gives unique colors, profile players keep theirs', () => {
    const t = make(3, 'single');
    t.players.forEach(p => { p.color = 'Blau'; });
    t.players[2].profileId = 'x';
    dedupeTourColors(t.players);
    expect(new Set(t.players.map(p => p.color)).size).toBe(3);
    expect(t.players[2].color).toBe('Blau');
  });
  it('random colors only when players exceed palette', () => {
    expect(tourRandomColors(make(9, 'single').players)).toBe(false);
    expect(tourRandomColors(make(10, 'single').players)).toBe(true);
  });
});
