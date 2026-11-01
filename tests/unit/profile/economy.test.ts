import { describe, expect, it } from 'vitest';
import { awardFor, gameAwards, levelFor, levelProgress, levelSegments, thresholdFor, tournamentAward, tournamentAwards } from '../../../src/profile/economy';
import { seededRng } from '../../../src/sim/rng';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import { nextMatch, recordResult, startRun } from '../../../src/tournament/run';

const noSmash: [number, number] = [0, 0];

describe('awardFor', () => {
  it('bot Mittel win 15:9 pays 20 gold and 110 xp', () => {
    expect(awardFor({ winner: 0, side: 0, sets: [1, 0], setScores: [[15, 9]], smashes: noSmash, mode: 'bot', botLevel: 1 })).toEqual({ gold: 20, xp: 110 });
  });
  it('bot Leicht loss 9:15 with 2 smashes pays no gold and 31 xp', () => {
    expect(awardFor({ winner: 1, side: 0, sets: [0, 1], setScores: [[9, 15]], smashes: [2, 0], mode: 'bot', botLevel: 0 })).toEqual({ gold: 0, xp: 31 });
  });
  it('bot Schwer scales by 1.5', () => {
    expect(awardFor({ winner: 0, side: 0, sets: [1, 0], setScores: [[15, 0]], smashes: noSmash, mode: 'bot', botLevel: 2 })).toEqual({ gold: 30, xp: 165 });
  });
  it('2p pays factor 1 to both sides, gold only to the winner', () => {
    const r = { winner: 1 as const, sets: [0, 1] as [number, number], setScores: [[10, 15]] as [number, number][], smashes: noSmash, mode: '2p' as const, botLevel: 2 };
    expect(awardFor({ ...r, side: 0 })).toEqual({ gold: 0, xp: 60 });
    expect(awardFor({ ...r, side: 1 })).toEqual({ gold: 20, xp: 110 });
  });
  it('bot vs bot pays nothing', () => {
    expect(awardFor({ winner: 0, side: 0, sets: [1, 0], setScores: [[15, 3]], smashes: [4, 0], mode: 'bots', botLevel: 1 })).toEqual({ gold: 0, xp: 0 });
  });
  it('rounds to whole numbers', () => {
    const a = awardFor({ winner: 0, side: 0, sets: [1, 0], setScores: [[11, 0]], smashes: [1, 0], mode: 'bot', botLevel: 0 });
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
  const r = { winner: 0 as const, sets: [1, 0] as [number, number], setScores: [[15, 9]] as [number, number][], smashes: [0, 0] as [number, number], mode: '2p' as const, botLevel: 1 };
  it('coop with two profiles: both get xp, only the winner gold', () => {
    expect(gameAwards(r, [true, true])).toEqual([{ gold: 20, xp: 110 }, { gold: 0, xp: 58 }]);
  });
  it('sides without a profile get null', () => {
    expect(gameAwards(r, [true, false])).toEqual([{ gold: 20, xp: 110 }, null]);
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
    startRun(t, seededRng(1));
    let guard = 0;
    while (nextMatch(t) && guard++ < 20) {
      expect(tournamentAwards(t).every(a => a.gold === 0)).toBe(true);
      recordResult(t, { winIdx: 0, score: [15, 7], sets: [1, 0], setsMode: 1, stats: ST });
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

// Neue Kurve (#107) und Serien (#114)
type G = Parameters<typeof awardFor>[0];
const g = (o: Partial<G>): G => ({ winner: 0, side: 0, sets: [1, 0], setScores: [[15, 9]], smashes: [0, 0], mode: 'bot', botLevel: 1, ...o });

describe('erstes Match eines frischen Profils (#107)', () => {
  const xp = (o: Partial<G>) => awardFor(g(o)).xp;
  const high = { setScores: [[30, 28]] as [number, number][], smashes: [15, 0] as [number, number] };
  // Turbo ist ein eingebauter Regelsatz: Satz bis 10 Punkte; ohne Schmetterbälle der schwächste Sieg
  const turbo = { setScores: [[10, 7]] as [number, number][] };
  it('Leicht bleibt auf Level 1, auch bei hohem Ergebnis (Verlängerung, viele Schmetterbälle)', () => {
    expect(xp({ botLevel: 0 })).toBe(55);
    expect(xp({ botLevel: 0, ...high })).toBe(85);
    expect(levelFor(xp({ botLevel: 0, ...high }))).toBe(1);
  });
  it('Mittel erreicht Level 2, auch bei hohem Ergebnis', () => {
    expect(xp({ botLevel: 1 })).toBe(110);
    expect(xp({ botLevel: 1, ...high })).toBe(170);
    expect(levelFor(xp({ botLevel: 1 }))).toBe(2);
    expect(levelFor(xp({ botLevel: 1, ...high }))).toBe(2);
  });
  it('Schwer erreicht Level 2, auch bei hohem Ergebnis höchstens 3', () => {
    expect(xp({ botLevel: 2 })).toBe(165);
    expect(xp({ botLevel: 2, ...high })).toBe(255);
    expect(levelFor(xp({ botLevel: 2 }))).toBe(2);
    expect(levelFor(xp({ botLevel: 2, ...high }))).toBeLessThanOrEqual(3);
  });
  it('Turbo-Sieg ohne Schmetterbälle: Leicht 50 XP (Level 1), Mittel 100 (Level 2), Schwer 150 (Level 2)', () => {
    expect([0, 1, 2].map(botLevel => xp({ botLevel, ...turbo }))).toEqual([50, 100, 150]);
    expect([0, 1, 2].map(botLevel => levelFor(xp({ botLevel, ...turbo })))).toEqual([1, 2, 2]);
  });
  it('eine Niederlage bringt weniger XP als ein Sieg derselben Stufe', () => {
    for (const botLevel of [0, 1, 2]) {
      const loss = awardFor(g({ botLevel, winner: 1, sets: [0, 1], setScores: [[14, 16]], smashes: [2, 0] }));
      expect(loss.xp).toBeLessThan(awardFor(g({ botLevel })).xp);
    }
  });
});

describe('Serien (#114)', () => {
  const bo3 = (o: Partial<G>) => awardFor(g({ setScores: [[15, 9], [15, 11]], sets: [2, 0], ...o }));
  it('2:0 gewonnen: Satzgold plus 50 % Serienbonus je Stufe', () => {
    expect(bo3({ botLevel: 2 })).toMatchObject({ gold: 75, seriesBonus: 15 });
    expect(bo3({ botLevel: 1 }).gold).toBe(50);
    expect(bo3({ botLevel: 0 }).gold).toBe(25);
    expect(bo3({ mode: '2p' }).gold).toBe(50);
  });
  it('2:1 gewonnen zahlt wie 2:0', () => {
    expect(bo3({ botLevel: 2, sets: [2, 1], setScores: [[15, 9], [12, 15], [15, 10]] }).gold).toBe(75);
  });
  it('1:2 verloren: Gold für den einen Satz, kein Bonus', () => {
    const a = bo3({ botLevel: 2, winner: 1, sets: [1, 2], setScores: [[15, 9], [12, 15], [10, 15]] });
    expect(a.gold).toBe(30);
    expect(a.seriesBonus).toBeUndefined();
  });
  it('0:2 verloren: kein Gold', () => {
    expect(bo3({ botLevel: 2, winner: 1, sets: [0, 2] }).gold).toBe(0);
  });
  it('Einzelsatz zahlt unverändert, ohne Serienbonus', () => {
    const a = awardFor(g({ botLevel: 2 }));
    expect(a.gold).toBe(30);
    expect(a.seriesBonus).toBeUndefined();
  });
  it('XP summiert Punkte und Schmetterbälle aller Sätze, Spiel- und Siegbonus einmal', () => {
    // Mittel: (15+12+15)·2 + 3·2 + 40 + 40 = 170
    expect(awardFor(g({ sets: [2, 1], setScores: [[15, 10], [12, 15], [15, 8]], smashes: [3, 1] })).xp).toBe(170);
  });
  it('Custom-Regeln mit mehr als einem Satz verhalten sich wie Bo3 (3:1 in Bo5)', () => {
    expect(awardFor(g({ botLevel: 2, sets: [3, 1], setScores: [[15, 9], [15, 9], [9, 15], [15, 9]] })).gold).toBe(3 * 30 + 15);
  });
});
