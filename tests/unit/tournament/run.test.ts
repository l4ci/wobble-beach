import { describe, expect, it } from 'vitest';
import { COLOR_NAMES, FREE_COLORS } from '../../../src/data/colors';
import { seededRng } from '../../../src/sim/rng';
import type { MatchStats } from '../../../src/sim/types';
import { nextMatch as peekMatch, podium } from '../../../src/tournament/bracket';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import type { TourFormat, Tournament } from '../../../src/tournament/model';
import { matchParams, nextMatch, recordResult, startRun } from '../../../src/tournament/run';

const ST: MatchStats = { longest: 0, rally: 0, smashes: [1, 2], faults: [0, 1], touches: [5, 6] };
const DEVS = ['wasd', 'arrows', 'mouse', 'touch'] as const;

function lobby(n: number, format: TourFormat = 'single'): Tournament {
  const t = newTournament(format);
  for (let i = 0; i < n; i++) t.players.push({ name: 'P' + i, color: COLOR_NAMES[i % COLOR_NAMES.length], device: DEVS[i % DEVS.length], profileId: null, stats: newPlayerStats() });
  return t;
}
const result = (winIdx: 0 | 1) => ({ winIdx, score: (winIdx === 0 ? [15, 7] : [7, 15]) as [number, number], points: (winIdx === 0 ? [15, 7] : [7, 15]) as [number, number], sets: [1, 0] as [number, number], setsMode: 1, stats: ST });

describe('tournament run', () => {
  it('recordResult accumulates stats and score text', () => {
    const t = lobby(2);
    startRun(t, seededRng(1));
    const m = nextMatch(t)!.m;
    recordResult(t, result(0));
    expect(m.score).toBe('15:7');
    const [wa, wb] = [t.players[m.a as number].stats, t.players[m.b as number].stats];
    expect(wa).toEqual({ games: 1, wins: 1, points: 15, touches: 5, smashes: 1, faults: 0 });
    expect(wb).toEqual({ games: 1, wins: 0, points: 7, touches: 6, smashes: 2, faults: 1 });
    expect(t.stage).toBe('done');
  });

  it('recordResult shows set score when best of 3', () => {
    const t = lobby(2);
    startRun(t, seededRng(1));
    const m = nextMatch(t)!.m;
    recordResult(t, { winIdx: 1, score: [3, 15], points: [3, 15], sets: [0, 2], setsMode: 3, stats: ST });
    expect(m.score).toBe('0:2 (3:15)');
    expect(t.lastResult).toEqual({ m, winner: m.b, loser: m.a });
  });

  it('startRun builds the bracket and enters running without a current match', () => {
    const t = lobby(4);
    startRun(t, seededRng(1));
    expect(t.stage).toBe('running');
    expect(t.cur).toBeNull();
    expect(t.order).toHaveLength(4);   // 2 semis + final + third place
  });

  it('nextMatch sets cur to the resolved players of the upcoming match', () => {
    const t = lobby(4);
    startRun(t, seededRng(1));
    const peek = peekMatch(t)!;
    const cur = nextMatch(t)!;
    expect(t.cur).toBe(cur);
    expect(cur.m).toBe(peek);
    expect(cur.a).toBe(t.players[peek.a as number]);
    expect(cur.b).toBe(t.players[peek.b as number]);
  });

  it('nextMatch returns null and clears cur once nothing is left', () => {
    const t = lobby(2);
    startRun(t, seededRng(1));
    nextMatch(t); recordResult(t, result(0));
    expect(nextMatch(t)).toBeNull();
    expect(t.cur).toBeNull();
  });

  it('matchParams copies colours and devices of the current match', () => {
    const t = lobby(4);
    startRun(t, seededRng(1));
    const cur = nextMatch(t)!;
    expect(matchParams(t, seededRng(9), () => COLOR_NAMES)).toEqual({ colors: [cur.a.color, cur.b.color], devices: [cur.a.device, cur.b.device] });
  });

  it('matchParams rerolls two different colours when players outnumber colours, and writes them back', () => {
    const t = lobby(COLOR_NAMES.length + 1);
    startRun(t, seededRng(1));
    const cur = nextMatch(t)!;
    const p = matchParams(t, seededRng(4), () => COLOR_NAMES);
    expect(p.colors[0]).not.toBe(p.colors[1]);
    expect([cur.a.color, cur.b.color]).toEqual(p.colors);
    expect(matchParams(t, seededRng(4), () => COLOR_NAMES)).toEqual(p);   // same seed, same colours
  });

  it('matchParams keeps a defined colour when a side pool is empty and b never copies a', () => {
    const t = lobby(3);
    startRun(t, seededRng(1));
    const cur = nextMatch(t)!;
    const only = cur.a.color;
    // b's pool without a's color is empty; a's pool is empty
    const p = matchParams(t, seededRng(4), pl => pl === cur.a ? [] : [only]);
    expect(p.colors[0]).toBe(cur.a.color);
    expect(p.colors[1]).not.toBe(p.colors[0]);
    expect(p.colors.every(c => c !== undefined)).toBe(true);
  });

  it('plays a 4-player tournament: results, next match, rematch', () => {
    const t = lobby(4);
    startRun(t, seededRng(2));
    const played: string[] = [];
    for (let g = 0; g < 10 && nextMatch(t); g++) {
      played.push(t.cur!.m.label);
      recordResult(t, result(0));
      expect(t.lastResult!.m).toBe(t.cur!.m);
    }
    expect(played).toHaveLength(4);
    expect(t.stage).toBe('done');
    expect(nextMatch(t)).toBeNull();
    const { first, second, third } = podium(t);
    expect([first, second, third].every(x => x !== null)).toBe(true);
    expect(t.players.reduce((n, p) => n + p.stats.games, 0)).toBe(8);

    startRun(t, seededRng(3));   // rematch, same players
    expect(t.stage).toBe('running');
    expect(t.lastResult).toBeNull();
    expect(t.players.every(p => p.stats.games === 0)).toBe(true);
    expect(nextMatch(t)).not.toBeNull();
  });

  it('matchParams draws both sides from the free five, distinct, with a fixed rng', () => {
    const t = lobby(6);
    t.players.forEach(p => { p.color = 'Rot'; });
    startRun(t, seededRng(1));
    nextMatch(t);
    const p = matchParams(t, { next: () => 0.5 }, () => FREE_COLORS);
    expect(p.colors).toEqual(['Grün', 'Gelb']);
    expect(t.cur!.a.color).toBe('Grün');
    expect(t.cur!.b.color).toBe('Gelb');
  });
});
