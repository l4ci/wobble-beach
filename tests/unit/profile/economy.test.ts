import { describe, expect, it } from 'vitest';
import { awardFor, gameAwards, levelFor, levelProgress, levelSegments, thresholdFor, tournamentAward, tournamentAwards } from '../../../src/profile/economy';
import { seededRng } from '../../../src/sim/rng';
import { buildBracket, nextMatch } from '../../../src/tournament/bracket';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import { tourRecord } from '../../../src/tournament/record';

const noSmash: [number, number] = [0, 0];

describe('awardFor', () => {
  it('bot Mittel win 15:9 pays 20 gold and 250 xp', () => {
    expect(awardFor({ winner: 0, side: 0, score: [15, 9], smashes: noSmash, mode: 'bot', botLevel: 1 })).toEqual({ gold: 20, xp: 250 });
  });
  it('bot Leicht loss 9:15 with 2 smashes pays no gold and 80 xp', () => {
    expect(awardFor({ winner: 1, side: 0, score: [9, 15], smashes: [2, 0], mode: 'bot', botLevel: 0 })).toEqual({ gold: 0, xp: 80 });
  });
  it('bot Schwer scales by 1.5', () => {
    expect(awardFor({ winner: 0, side: 0, score: [15, 0], smashes: noSmash, mode: 'bot', botLevel: 2 })).toEqual({ gold: 30, xp: 375 });
  });
  it('2p pays factor 1 to both sides, gold only to the winner', () => {
    const r = { winner: 1 as const, score: [10, 15] as [number, number], smashes: noSmash, mode: '2p' as const, botLevel: 2 };
    expect(awardFor({ ...r, side: 0 })).toEqual({ gold: 0, xp: 150 });
    expect(awardFor({ ...r, side: 1 })).toEqual({ gold: 20, xp: 250 });
  });
  it('bot vs bot pays nothing', () => {
    expect(awardFor({ winner: 0, side: 0, score: [15, 3], smashes: [4, 0], mode: 'bots', botLevel: 1 })).toEqual({ gold: 0, xp: 0 });
  });
  it('rounds to whole numbers', () => {
    const a = awardFor({ winner: 0, side: 0, score: [11, 0], smashes: [1, 0], mode: 'bot', botLevel: 0 });
    expect(Number.isInteger(a.gold) && Number.isInteger(a.xp)).toBe(true);
  });
});

describe('tournamentAward', () => {
  it('pays 60 gold for place 1 only', () => {
    expect(tournamentAward(1)).toEqual({ gold: 60, xp: 0 });
    expect(tournamentAward(2)).toEqual({ gold: 0, xp: 0 });
  });
});

describe('levelFor', () => {
  it('follows 100*(L-1)^2', () => {
    expect(levelFor(0)).toBe(1);
    expect(levelFor(99)).toBe(1);
    expect(levelFor(100)).toBe(2);
    expect(levelFor(1599)).toBe(4);
    expect(levelFor(1600)).toBe(5);
    expect(levelFor(8100)).toBe(10);
    expect(thresholdFor(5)).toBe(1600);
  });
});

describe('gameAwards', () => {
  const r = { winner: 0 as const, score: [15, 9] as [number, number], smashes: [0, 0] as [number, number], mode: '2p' as const, botLevel: 1 };
  it('coop with two profiles: both get xp, only the winner gold', () => {
    expect(gameAwards(r, [true, true])).toEqual([{ gold: 20, xp: 250 }, { gold: 0, xp: 140 }]);
  });
  it('sides without a profile get null', () => {
    expect(gameAwards(r, [true, false])).toEqual([{ gold: 20, xp: 250 }, null]);
    expect(gameAwards({ ...r, mode: 'bots' }, [false, false])).toEqual([null, null]);
  });
  it('bot vs bot pays nothing even with profiles', () => {
    expect(gameAwards({ ...r, mode: 'bots' }, [true, true])).toEqual([{ gold: 0, xp: 0 }, { gold: 0, xp: 0 }]);
  });
});

describe('tournamentAwards', () => {
  const ST = { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] } as never;
  it('pays place 1 once, only when the tournament is done', () => {
    const t = newTournament('single');
    for (let i = 0; i < 4; i++) t.players.push({ name: 'P' + i, color: 'Orange', device: 'wasd', profileId: 'x' + i, stats: newPlayerStats() });
    buildBracket(t, seededRng(1));
    let guard = 0;
    while (nextMatch(t) && guard++ < 20) {
      expect(tournamentAwards(t).every(a => a.gold === 0)).toBe(true);
      const m = nextMatch(t)!;
      t.cur = { a: t.players[m.a as number], b: t.players[m.b as number], m };
      tourRecord(t, { winIdx: 0, score: [15, 7], sets: [1, 0], setsMode: 1, stats: ST });
    }
    expect(t.stage).toBe('done');
    const awards = tournamentAwards(t);
    expect(awards.map(a => a.gold).sort((a, b) => b - a)).toEqual([60, 0, 0, 0]);
  });
});

describe('levelProgress (#73 AC-6)', () => {
  it.each([
    [0, { level: 1, into: 0, span: 100, left: 100 }],
    [99, { level: 1, into: 99, span: 100, left: 1 }],
    [100, { level: 2, into: 0, span: 300, left: 300 }],
    [899, { level: 3, into: 499, span: 500, left: 1 }],
    [900, { level: 4, into: 0, span: 700, left: 700 }],
    [1240, { level: 4, into: 340, span: 700, left: 360 }],
    [1600, { level: 5, into: 0, span: 900, left: 900 }],
  ])('xp %i', (xp, exp) => { expect(levelProgress(xp)).toEqual(exp); });
});

describe('levelSegments (#73 AC-4: ein Eintrag je durchlaufenem Level)', () => {
  it('Level-Up: Rest des alten Levels, dann Anteil im neuen', () => {
    expect(levelSegments(90, 340)).toEqual([{ level: 1, from: 0.9, to: 1 }, { level: 2, from: 0, to: 0.8 }]);
  });
  it('ohne Schwellenwechsel ein Segment', () => {
    expect(levelSegments(100, 150)).toEqual([{ level: 2, from: 0, to: 50 / 300 }]);
  });
  it('Sprung über mehrere Level läuft jedes Level voll', () => {
    expect(levelSegments(90, 1600)).toEqual([
      { level: 1, from: 0.9, to: 1 }, { level: 2, from: 0, to: 1 }, { level: 3, from: 0, to: 1 }, { level: 4, from: 0, to: 1 }, { level: 5, from: 0, to: 0 },
    ]);
  });
});
