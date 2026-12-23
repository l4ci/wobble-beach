import { describe, expect, it } from 'vitest';
import * as bracket from '../../../src/tournament/bracket';
import { newPlayerStats, newTournament, type Match, type TourFormat } from '../../../src/tournament/model';
import { nextMatch, recordResult, startRun } from '../../../src/tournament/run';
import { seededRng } from '../../../src/sim/rng';

const STATS = { longest: 1, rally: 1, smashes: [0, 0], faults: [0, 0], touches: [1, 1] } as const;
const CASES = (['single', 'double'] as const).flatMap(format => [2, 3, 4, 5, 6, 7, 8].map(n => [format, n] as const));

function run(format: TourFormat, n: number) {
  const tour = newTournament(format);
  tour.players = Array.from({ length: n }, (_, i) => ({ name: `P${i}`, color: 'Rot', device: 'wasd', profileId: null, stats: newPlayerStats() }));
  startRun(tour, seededRng(n));
  return tour;
}

// #2816: the numbers on the boxes and in the open places are the ones the subtitle counts ("Final · Match 3").
describe('match numbers', () => {
  it.each(CASES)('%s with %i players: the numbers of the start are the order of play', (format, n) => {
    const tour = run(format, n), numbers = bracket.matchNumbers(tour), rng = seededRng(n + 50);
    let played = 0;
    while (nextMatch(tour)) {
      const m = tour.cur!.m;
      played++;
      expect(numbers.get(m) ?? bracket.matchNumbers(tour).get(m)).toBe(played);   // the decider joins during the run
      recordResult(tour, { winIdx: rng.next() < 0.5 ? 0 : 1, score: [15, 9], points: [15, 9], sets: [1, 0], setsMode: 1, stats: structuredClone(STATS) as never });
    }
    expect(played).toBe(bracket.matchNumbers(tour).size);
  });

  it.each(CASES)('%s with %i players: an open place names the match that really fills it', (format, n) => {
    const tour = run(format, n), numbers = bracket.matchNumbers(tour), rng = seededRng(n + 90);
    const claims: { m: Match; slot: 'a' | 'b'; from: ReturnType<typeof bracket.filledBy> }[] = [];
    for (const m of tour.order) for (const slot of ['a', 'b'] as const) if (m[slot] === undefined) claims.push({ m, slot, from: bracket.filledBy(m, slot) });
    while (nextMatch(tour)) recordResult(tour, { winIdx: rng.next() < 0.5 ? 0 : 1, score: [15, 9], points: [15, 9], sets: [1, 0], setsMode: 1, stats: structuredClone(STATS) as never });
    for (const { m, slot, from } of claims) {
      if (!from) { expect(m[slot]).toBeNull(); continue; }
      expect(numbers.has(from.m)).toBe(true);
      const winner = from.m.winner, loser = winner === from.m.a ? from.m.b : from.m.a;
      expect(m[slot]).toBe(from.kind === 'W' ? winner : loser);
    }
  });
});
