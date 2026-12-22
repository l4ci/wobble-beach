import { describe, expect, it } from 'vitest';
import { COLOR_NAMES, FREE_COLORS, type ColorName } from '../../../src/data/colors';
import { seededRng } from '../../../src/sim/rng';
import { buildBracket, dedupeTourColors, isEliminated, nextMatch, podium, roundName, tourRandomColors } from '../../../src/tournament/bracket';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import type { Match, TourFormat, Tournament } from '../../../src/tournament/model';
import { matchParams, nextMatch as beginMatch, recordResult } from '../../../src/tournament/run';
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
  const m = beginMatch(t)!.m;
  recordResult(t, { winIdx, score: winIdx === 0 ? [15, 7] : [7, 15], points: winIdx === 0 ? [15, 7] : [7, 15], sets: [1, 0], setsMode: 1, stats: ST });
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
  it('single 3 players: one bye, third place is the lone semifinal loser', () => {
    const t = make(3, 'single');
    expect(t.rounds.map(r => r.length)).toEqual([2, 1]);
    const byes = t.rounds[0].filter(m => m.score === 'Freilos');
    expect(byes).toHaveLength(1);
    const bye = byes[0], real = t.rounds[0].find(m => m !== bye)!;
    expect(bye.done).toBe(true);
    expect(bye.winner).toBe(bye.a ?? bye.b);
    expect(real.done).toBe(false);
    expect(nextMatch(t)).toBe(real);
    // play: side a wins; final = bye player vs real winner
    const m = play(t, 0);
    expect(m).toBe(real);
    const fin = t.rounds[1][0];
    expect([fin.a, fin.b].sort()).toEqual([bye.winner, real.a].sort());
    play(t, 0);
    expect(t.stage).toBe('done');
    const p = podium(t);
    expect(p.first).toBe(fin.a);
    expect(p.second).toBe(fin.b);
    expect(p.third).toBe(real.b);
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
          0,
        ],
        [
          6,
          7,
        ],
        [
          1,
          5,
        ],
        [
          2,
          3,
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
    expect([final.a, final.b].filter(x => x === undefined)).toHaveLength(1);
  });
  it('nextMatch returns null when finished', () => {
    const t = make(4, 'single');
    playAll(t);
    expect(nextMatch(t)).toBeNull();
    expect(t.stage).toBe('done');
  });
  it('double: loser-side grand final win adds a decider', () => {
    const t = make(2, 'double');
    // 2 players: one WB round, no lb; GF = WB final winner vs its loser
    play(t, 0);
    play(t, 1);
    expect(t.gf.map(g => g.label)).toEqual(['Grand Final', 'Entscheidungsmatch']);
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
  it('double 4 players, a always wins: explicit podium order', () => {
    const t = make(4, 'double');
    playAll(t, 0);
    const gf = t.gf[0];
    // WB winner beats LB winner in the grand final -> no decider
    expect(t.gf).toHaveLength(1);
    expect(gf.winner).toBe(gf.a);
    const lbFinal = t.lb[t.lb.length - 1][0];
    expect(podium(t)).toEqual({ first: gf.a, second: gf.b, third: lbFinal.b });
    expect(new Set(Object.values(podium(t))).size).toBe(3);
  });
  it('double 4 players, b always wins: decider crowns the LB winner', () => {
    const t = make(4, 'double');
    playAll(t, 1);
    expect(t.gf.map(g => g.label)).toEqual(['Grand Final', 'Entscheidungsmatch']);
    const decider = t.gf[1];
    expect(decider.winner).toBe(decider.b);
    const lbFinal = t.lb[t.lb.length - 1][0];
    expect(podium(t)).toEqual({ first: decider.b, second: decider.a, third: lbFinal.a });
    expect(new Set(Object.values(podium(t))).size).toBe(3);
    expect(t.stage).toBe('done');
  });
  it('double: eliminated after exactly two losses, with explicit expectations', () => {
    const t = make(4, 'double');
    // WB1: both matches, side a wins -> two WB losers (b1, b2) with one loss each
    const w1 = play(t), w2 = play(t);
    const [l1, l2] = [w1.b as number, w2.b as number];
    for (const p of [l1, l2, w1.a as number, w2.a as number]) expect(isEliminated(t, p)).toBe(false);
    // LB1: l1 vs l2, side a wins -> side b has two losses
    const lb1 = play(t);
    expect(lb1.label).toBe('Verlierer-Runde 1');
    expect(isEliminated(t, lb1.b as number)).toBe(true);
    expect(isEliminated(t, lb1.a as number)).toBe(false);
  });
  it('double: the WB champion who loses the grand final is not out before the decider', () => {
    const t = make(4, 'double');
    // Side a wins every match except the grand final, which side b (the LB winner) wins.
    while (t.gf.length === 1 && !t.gf[0].done) {
      const next = beginMatch(t)!.m;
      play(t, next === t.gf[0] ? 1 : 0);
    }
    expect(t.gf).toHaveLength(2);
    const [gf, decider] = t.gf;
    const wbChamp = gf.a as number, lbChamp = gf.b as number;
    // One real loss each: the champion is still in, heading to the decider.
    expect(isEliminated(t, wbChamp)).toBe(false);
    expect(isEliminated(t, lbChamp)).toBe(false);
    expect(beginMatch(t)!.m).toBe(decider);
    play(t, 1);
    expect(t.stage).toBe('done');
    expect(isEliminated(t, wbChamp)).toBe(true);
    expect(isEliminated(t, lbChamp)).toBe(false);
  });
  it('double: after a full run everyone but the champion is eliminated', () => {
    const t = make(4, 'double');
    playAll(t);
    const p = podium(t);
    expect(isEliminated(t, p.first!)).toBe(false);
    const elim = [0, 1, 2, 3].filter(i => isEliminated(t, i));
    expect(elim.sort()).toEqual([0, 1, 2, 3].filter(i => i !== p.first));
    expect(elim).not.toContain(p.first);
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
    dedupeTourColors(t.players, () => COLOR_NAMES);
    expect(new Set(t.players.map(p => p.color)).size).toBe(3);
    expect(t.players[2].color).toBe('Blau');
  });
  it('random colors only when some entrant has no unique colour', () => {
    const all = () => COLOR_NAMES;
    const named = (n: number) => { const t = make(n, 'single'); t.players.forEach((p, i) => { p.color = COLOR_NAMES[i % COLOR_NAMES.length]; }); return t.players; };
    expect(tourRandomColors(named(COLOR_NAMES.length), all)).toBe(false);
    expect(tourRandomColors(named(COLOR_NAMES.length + 1), all)).toBe(true);
  });
});

describe('pool', () => {
  const free = () => FREE_COLORS;
  const players = (n: number, colors: ColorName[]) => { const t = make(n, 'single'); t.players.forEach((p, i) => { p.color = colors[i]; }); return t.players; };

  it('six free-only entrants: five get distinct free colours, the sixth needs per-match draws', () => {
    const ps = players(6, ['Rot', 'Rot', 'Rot', 'Rot', 'Rot', 'Rot']);
    dedupeTourColors(ps, free);
    expect(ps.slice(0, 5).map(p => p.color)).toEqual(['Rot', 'Orange', 'Blau', 'Grün', 'Gelb']);
    expect(ps[5].color).toBe('Rot');
    expect(tourRandomColors(ps, free)).toBe(true);
  });
  it('an entrant with one extra owned colour keeps it', () => {
    const poolOf = (p: { name: string }) => p.name === 'P0' ? [...FREE_COLORS, 'Gold' as ColorName] : FREE_COLORS;
    const ps = players(2, ['Gold', 'Rot']);
    dedupeTourColors(ps, poolOf);
    expect(ps.map(p => p.color)).toEqual(['Gold', 'Rot']);
    expect(tourRandomColors(ps, poolOf)).toBe(false);
  });
  it('a detached entrant (host pool, free five) loses a paid colour it held', () => {
    const ps = players(2, ['Gold', 'Rot']);
    dedupeTourColors(ps, free);
    expect(ps.map(p => p.color)).toEqual(['Orange', 'Rot']);
  });
  it('an entrant whose pool shrinks before a later match is drawn inside the new pool', () => {
    const t = make(2, 'single');
    t.players[0].color = 'Gold'; t.players[1].color = 'Pink';
    const m = beginMatch(t)!;
    const rng = { next: () => 0.99 };
    const params = matchParams(t, rng, free);
    expect(params.colors).toEqual(['Orange', 'Gelb']);
    expect(m.a.color).toBe('Orange');
    expect(m.b.color).toBe('Gelb');
  });
});
