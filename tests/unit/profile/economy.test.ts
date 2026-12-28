import { BOT_FACTOR } from '../../../src/data/economy';
import { describe, expect, it } from 'vitest';
import { afkAward, awardFor, fullMatchOf, gameAwards, setExtraFor, levelFor, levelProgress, levelSegments, levelRewards, milestoneItemsUpTo, shownEconomy, thresholdFor, tournamentAward } from '../../../src/profile/economy';
import { tournamentAwards } from '../../../src/profile/tournament-awards';
import { itemById } from '../../../src/data/items';
import { seededRng } from '../../../src/sim/rng';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import { nextMatch, recordResult, startRun } from '../../../src/tournament/run';

const noSmash: [number, number] = [0, 0];

describe('awardFor', () => {
  it('bot Medium win 15:9 pays 30 gold and 110 xp', () => {
    expect(awardFor({ winner: 0, side: 0, sets: [1, 0], setScores: [[15, 9]], smashes: noSmash, mode: 'bot', target: 15, pointsToWin: 15, botLevel: 1 })).toMatchObject({ gold: 30, xp: 110 });
  });
  it('bot Easy loss 9:15 with 2 smashes pays 5 gold and 31 xp', () => {
    expect(awardFor({ winner: 1, side: 0, sets: [0, 1], setScores: [[9, 15]], smashes: [2, 0], mode: 'bot', target: 15, pointsToWin: 15, botLevel: 0 })).toMatchObject({ gold: 5, xp: 31 });
  });
  it('bot Hard scales by 1.5', () => {
    expect(awardFor({ winner: 0, side: 0, sets: [1, 0], setScores: [[15, 0]], smashes: noSmash, mode: 'bot', target: 15, pointsToWin: 15, botLevel: 2 })).toMatchObject({ gold: 45, xp: 165 });
  });
  it('2p pays factor 1 to both sides, gold to both sides', () => {
    const r = { winner: 1 as const, sets: [0, 1] as [number, number], setScores: [[10, 15]] as [number, number][], smashes: noSmash, mode: '2p' as const, target: 15, pointsToWin: 15, botLevel: 2 };
    expect(awardFor({ ...r, side: 0 })).toMatchObject({ gold: 10, xp: 60 });
    expect(awardFor({ ...r, side: 1 })).toMatchObject({ gold: 30, xp: 110 });
  });
  it('bot vs bot pays nothing', () => {
    expect(awardFor({ winner: 0, side: 0, sets: [1, 0], setScores: [[15, 3]], smashes: [4, 0], mode: 'bots', target: 15, pointsToWin: 15, botLevel: 1 })).toEqual({ gold: 0, xp: 0 });
  });
  it('rounds to whole numbers', () => {
    const a = awardFor({ winner: 0, side: 0, sets: [1, 0], setScores: [[11, 0]], smashes: [1, 0], mode: 'bot', target: 15, pointsToWin: 15, botLevel: 0 });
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
  const r = { winner: 0 as const, sets: [1, 0] as [number, number], setScores: [[15, 9]] as [number, number][], smashes: [0, 0] as [number, number], mode: '2p' as const, target: 15, pointsToWin: 15, botLevel: 1 };
  it('coop with two profiles: both get xp, both get gold', () => {
    expect(gameAwards(r, [true, true])).toMatchObject([{ gold: 30, xp: 110 }, { gold: 9, xp: 58 }]);
  });
  it('sides without a profile get null', () => {
    expect(gameAwards(r, [true, false])).toMatchObject([{ gold: 30, xp: 110 }, null]);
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
      recordResult(t, { winIdx: 0, score: [15, 7], points: [15, 7], sets: [1, 0], setsMode: 1, stats: ST });
    }
    expect(t.stage).toBe('done');
    const awards = tournamentAwards(t);
    expect(awards.map(a => a.gold).sort((a, b) => b - a)).toEqual([60, 0, 0, 0]);
  });

  // #1667 D1: a Custom tournament pays first-place gold from a points target of 15; below, place 1 is paid like every other place.
  it.each([
    ['Custom 15', { points: 15 }, 60],
    ['Custom 21 with one set', { points: 21, sets: 1 }, 60],
    ['Custom 10', { points: 10 }, 0],
    ['Custom 5', { points: 5 }, 0],
  ] as const)('%s pays first place %i gold', (_, over, gold) => {
    const t = newTournament('single');
    for (let i = 0; i < 4; i++) t.players.push({ name: 'P' + i, color: 'Orange', device: 'wasd', profileId: 'x' + i, stats: newPlayerStats() });
    startRun(t, seededRng(1), { ...CUSTOM_DEFAULT, on: true, ...over });
    let guard = 0;
    while (nextMatch(t) && guard++ < 20) recordResult(t, { winIdx: 0, score: [15, 7], points: [15, 7], sets: [1, 0], setsMode: 1, stats: ST });
    expect(t.stage).toBe('done');
    expect(Math.max(...tournamentAwards(t).map(a => a.gold)), `expected gold ${gold} for a custom tournament to ${over.points} points`).toBe(gold);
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

describe('levelSegments (#73 AC-4: one entry per level passed through)', () => {
  it('level-up: rest of the old level, then the share in the new one', () => {
    expect(levelSegments(90, 340)).toEqual([{ level: 1, from: 0.9, to: 1 }, { level: 2, from: 0, to: 0.8 }]);
  });
  it('one segment without crossing a threshold', () => {
    expect(levelSegments(100, 150)).toEqual([{ level: 2, from: 0, to: 50 / 300 }]);
  });
  it('a jump across several levels fills each level', () => {
    expect(levelSegments(90, 1600)).toEqual([
      { level: 1, from: 0.9, to: 1 }, { level: 2, from: 0, to: 1 }, { level: 3, from: 0, to: 1 }, { level: 4, from: 0, to: 1 }, { level: 5, from: 0, to: 0 },
    ]);
  });
});

// XP curve (#107) and point gold (#432)
type G = Parameters<typeof awardFor>[0];
const g = (o: Partial<G>): G => ({ winner: 0, side: 0, sets: [1, 0], setScores: [[15, 9]], smashes: [0, 0], mode: 'bot', target: 15, pointsToWin: 15, botLevel: 1, ...o });

describe('first match of a fresh profile (#107)', () => {
  const xp = (o: Partial<G>) => awardFor(g(o)).xp;
  const high = { setScores: [[30, 28]] as [number, number][], smashes: [15, 0] as [number, number] };
  // Turbo is a built-in rule set: sets to 10 points; without spikes it is the weakest win
  const turbo = { setScores: [[10, 7]] as [number, number][] };
  it('Easy stays at level 1, even with a high score (extended set, many spikes)', () => {
    expect(xp({ botLevel: 0 })).toBe(55);
    expect(xp({ botLevel: 0, ...high })).toBe(85);
    expect(levelFor(xp({ botLevel: 0, ...high }))).toBe(1);
  });
  it('Medium reaches level 2, even with a high score', () => {
    expect(xp({ botLevel: 1 })).toBe(110);
    expect(xp({ botLevel: 1, ...high })).toBe(170);
    expect(levelFor(xp({ botLevel: 1 }))).toBe(2);
    expect(levelFor(xp({ botLevel: 1, ...high }))).toBe(2);
  });
  it('Hard reaches level 2, and at most 3 even with a high score', () => {
    expect(xp({ botLevel: 2 })).toBe(165);
    expect(xp({ botLevel: 2, ...high })).toBe(255);
    expect(levelFor(xp({ botLevel: 2 }))).toBe(2);
    expect(levelFor(xp({ botLevel: 2, ...high }))).toBeLessThanOrEqual(3);
  });
  it('Turbo win without spikes: Easy 50 XP (level 1), Medium 100 (level 2), Hard 150 (level 2)', () => {
    expect([0, 1, 2].map(botLevel => xp({ botLevel, ...turbo }))).toEqual([50, 100, 150]);
    expect([0, 1, 2].map(botLevel => levelFor(xp({ botLevel, ...turbo })))).toEqual([1, 2, 2]);
  });
  it('a loss earns less XP than a win at the same difficulty', () => {
    for (const botLevel of [0, 1, 2]) {
      const loss = awardFor(g({ botLevel, winner: 1, sets: [0, 1], setScores: [[14, 16]], smashes: [2, 0] }));
      expect(loss.xp).toBeLessThan(awardFor(g({ botLevel })).xp);
    }
  });
});

describe('points gold (#432)', () => {
  const cases: { name: string; result: Partial<G>; expected: [number, number] }[] = [
    { name: 'Bo1 medium', result: { setScores: [[15, 10]] }, expected: [30, 10] },
    { name: 'Bo1 blowout', result: { setScores: [[15, 3]] }, expected: [30, 3] },
    { name: 'Bo3 sweep', result: { sets: [2, 0], setScores: [[15, 8], [15, 11]] }, expected: [50, 19] },
    { name: 'Bo3 close', result: { sets: [2, 1], setScores: [[15, 10], [10, 15], [15, 12]] }, expected: [60, 42] },
    { name: 'Bo5 close', result: { sets: [3, 2], setScores: [[15, 10], [10, 15], [15, 12], [10, 15], [15, 13]] }, expected: [90, 75] },
    { name: 'Turbo', result: { target: 10, pointsToWin: 10, setScores: [[10, 7]] }, expected: [23, 7] },
    { name: 'easy', result: { botLevel: 0, setScores: [[15, 10]] }, expected: [15, 5] },
    { name: 'hard', result: { botLevel: 2, setScores: [[15, 10]] }, expected: [45, 15] },
    { name: 'round after factor', result: { botLevel: 0, setScores: [[15, 9]] }, expected: [15, 5] },
    { name: 'Custom capped at standard target', result: { mode: '2p', setScores: [[50, 40]] }, expected: [30, 15] },
    { name: 'deuce capped per side', result: { setScores: [[17, 15]] }, expected: [30, 15] },
    { name: 'zero point loss', result: { setScores: [[15, 0]] }, expected: [30, 0] },
    { name: 'tournament factor 1', result: { mode: 'tournament', botLevel: 2, setScores: [[15, 10]] }, expected: [30, 10] },
    { name: 'bots', result: { mode: 'bots', setScores: [[15, 10]] }, expected: [0, 0] },
  ];
  it.each(cases)('$name pays both sides', ({ name, result, expected }) => {
    const actual = ([0, 1] as const).map(side => awardFor(g({ ...result, side })).gold);
    console.log(`MEASURE ${name}: gold=${actual.join('/')}`);
    expect(actual).toEqual(expected);
  });
  it('carries the pre-factor parts for both sides', () => {
    const result = { botLevel: 2, sets: [2, 1] as [number, number], setScores: [[15, 10], [10, 15], [15, 12]] as [number, number][] };
    expect(awardFor(g(result))).toMatchObject({ gold: 90, goldPoints: 40, goldSets: 10, goldGame: 10 });
    expect(awardFor(g({ ...result, side: 1 }))).toMatchObject({ gold: 63, goldPoints: 37, goldSets: 5, goldGame: 0 });
  });
  it('XP still counts uncapped points, smashes and bonuses once', () => {
    expect(awardFor(g({ setScores: [[50, 40]], smashes: [3, 1] })).xp).toBe(186);
    expect(awardFor(g({ sets: [2, 1], setScores: [[15, 10], [12, 15], [15, 8]], smashes: [3, 1] })).xp).toBe(170);
  });
});

describe('afkAward (282)', () => {
  const base = { target: 15, pointsToWin: 15, setsToWin: 2, smashes: [2, 1] as [number, number] };
  it('8-3 before any completed set: 20 gold floor for the winner, XP from the open-set points', () => {
    const r = { ...base, winner: 0 as const, sets: [0, 0] as [number, number], setScores: [] as [number, number][], score: [8, 3] as [number, number] };
    expect(afkAward({ ...r, side: 0 })).toEqual({ gold: 20, xp: 8 * 2 + 2 * 2 + 40 + 40 });
    expect(afkAward({ ...r, side: 1 })).toMatchObject({ gold: 0, xp: 3 * 2 + 1 * 2 + 40 });
  });
  it('completed 15-9 plus open 3-8: points counted once, completed-set gold kept, no series bonus', () => {
    const r = { ...base, winner: 0 as const, sets: [1, 0] as [number, number], setScores: [[15, 9]] as [number, number][], score: [3, 8] as [number, number] };
    expect(afkAward({ ...r, side: 0 })).toMatchObject({ gold: 20, xp: (15 + 3) * 2 + 4 + 80 });
    expect(afkAward({ ...r, side: 1 })).toMatchObject({ gold: 9, xp: (9 + 8) * 2 + 2 + 40 });
  });
  it('the floor never lowers a larger completed-set gold; the series bonus needs the sets', () => {
    const big = { ...base, winner: 0 as const, setScores: [[15, 2], [15, 1]] as [number, number][], score: [0, 0] as [number, number] };
    expect(afkAward({ ...big, side: 0, sets: [2, 0] })).toMatchObject({ gold: 15 + 15 + 10 + 10 });
    expect(afkAward({ ...big, side: 0, sets: [2, 0], setsToWin: 3 })).toMatchObject({ gold: 40 });
    expect(afkAward({ ...big, side: 0, sets: [2, 0], setsToWin: 3, winner: 0 }).goldGame).toBe(0);
  });
});

describe('set extra by points target', () => {
  it.each([[5, 1], [10, 3], [15, 5], [21, 8], [25, 10]])('target %i pays %i per set', (target, extra) => {
    expect(setExtraFor(target)).toBe(extra);
  });
  it('an unknown target pays the default 5', () => {
    expect(setExtraFor(7)).toBe(5);
  });
  it('custom bot match awards with bot factor', () => {
    const r = { winner: 0 as const, side: 0 as const, sets: [2, 0] as [number, number], setScores: [[5, 2], [5, 3]] as [number, number][], smashes: noSmash, mode: 'bot' as const, target: 15, pointsToWin: 5, botLevel: 2 };
    // gold: (5 + 5 points + 2 sets * 1 + 10 win) * 1.5 = 33; xp: (10 points * 2 + (40 game + 40 win) * 5/15) * 1.5 = 70 (#1048)
    expect(awardFor(r)).toMatchObject({ gold: 33, xp: 70, goldPoints: 10, goldSets: 2, goldGame: 10 });
  });
});

describe('levelRewards', () => {
  it('pays 20 x the new level for each level gained', () => {
    expect(levelRewards(2, 3)).toEqual({ gold: 60, items: [] });
    expect(levelRewards(2, 5).gold).toBe(60 + 80 + 100);
  });
  it('pays nothing for the same or a lower level', () => {
    expect(levelRewards(4, 4)).toEqual({ gold: 0, items: [] });
    expect(levelRewards(9, 3)).toEqual({ gold: 0, items: [] });
  });
  it('doubles level 45 and every tenth after, while old milestones pay normal gold', () => {
    expect(levelRewards(29, 30)).toEqual({ gold: 600, items: [] });
    expect(levelRewards(29, 31)).toEqual({ gold: 600 + 620, items: [] });
    expect(levelRewards(19, 20).gold).toBe(400);
    for (const l of [30, 40, 50, 60]) expect(levelRewards(l - 1, l).gold).toBe(20 * l);
    for (const l of [45, 55, 65]) expect(levelRewards(l - 1, l)).toEqual({ gold: 40 * l, items: [] });
  });
});

describe('levelRewards milestones', () => {
  it('withholds seasonal cosmetics outside their season while preserving gold and ordinary milestones', () => {
    const item = itemById('headband:gold')!;
    const previous = item.season;
    item.season = 'halloween';
    try {
      expect(levelRewards(4, 5)).toEqual({ gold: 100, items: [] });
      expect(levelRewards(4, 15, ['winter'])).toEqual({ gold: 2200, items: ['cap:gold'] });
      expect(levelRewards(4, 15, ['winter', 'halloween'])).toEqual({ gold: 2200, items: ['headband:gold', 'cap:gold'] });
      expect(milestoneItemsUpTo(15)).toEqual(['cap:gold']);
      expect(milestoneItemsUpTo(15, ['winter'])).toEqual(['cap:gold']);
      expect(milestoneItemsUpTo(15, ['halloween'])).toEqual(['headband:gold', 'cap:gold']);
    } finally {
      if (previous === undefined) delete item.season;
      else item.season = previous;
    }
  });
  it('returns the milestone item of each milestone level passed', () => {
    expect(levelRewards(4, 5).items).toEqual(['headband:gold']);
    expect(levelRewards(1, 35).items).toEqual(['headband:gold', 'cap:gold', 'wizard:gold', 'crown:gold']);
    expect(levelRewards(5, 14).items).toEqual([]);
    for (const [l, id] of [[5, 'headband:gold'], [15, 'cap:gold'], [25, 'wizard:gold'], [35, 'crown:gold']] as const) {
      expect(levelRewards(l - 1, l).items).toEqual([id]);
      expect(milestoneItemsUpTo(l - 1)).not.toContain(id);
    }
  });
});

describe('awardFor short custom matches (#1048)', () => {
  const base = { winner: 0 as const, side: 0 as const, sets: [1, 0] as [number, number], smashes: [0, 0] as [number, number], mode: 'bot' as const, botLevel: 1 };
  it('scales the flat match XP by pointsToWin / 15 below 15 points, leaving point XP and gold alone', () => {
    // 5 points won 5:0: 10 point-XP + (40 + 40) * 5/15 = 10 + 27 (rounded)
    const a = awardFor({ ...base, setScores: [[5, 0]], target: 15, pointsToWin: 5 });
    expect(a.xp).toBe(37);
    expect(a.gold).toBe(5 + 1 + 10);
  });
  it('pays a standard Turbo match (10 of 10) exactly as before', () => {
    expect(awardFor({ ...base, setScores: [[10, 0]], target: 10, pointsToWin: 10 }).xp).toBe(20 + 80);
  });
  it('scales a custom 10-point game that is not Turbo', () => {
    expect(awardFor({ ...base, setScores: [[10, 0]], target: 15, pointsToWin: 10 }).xp).toBe(20 + Math.round(80 * 10 / 15));
  });
  it('afkAward scales the same way', () => {
    const a = afkAward({ winner: 0, side: 0, sets: [1, 0], setScores: [[5, 0]], score: [0, 0], smashes: [0, 0], target: 15, pointsToWin: 5, setsToWin: 1 });
    expect(a.xp).toBe(10 + Math.round(80 * 5 / 15));
  });
});

describe('gameAwards idle side (#1048)', () => {
  const r = { winner: 0 as const, sets: [1, 0] as [number, number], setScores: [[15, 3]] as [number, number][], smashes: [0, 0] as [number, number], mode: '2p' as const, target: 15, pointsToWin: 15, botLevel: 1 };
  it('pays an idle side nothing and leaves the other side alone', () => {
    const [a, b] = gameAwards(r, [true, true], [false, true]);
    expect(a).toMatchObject({ gold: 30, xp: 110 });
    expect(b).toEqual({ gold: 0, xp: 0 });
  });
  it('pays both sides without an idle flag', () => {
    expect(gameAwards(r, [true, true])[1]!.xp).toBeGreaterThan(0);
  });
});

describe('fullMatchOf in a Custom tournament (#1667)', () => {
  it.each([[10, false], [21, true]] as const)('a tournament to %i points is as full as a 2 Players match: %s', (points, full) => {
    const rules = (mode: '2p' | 'tournament') => ({ mode, turbo: true, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT, on: true, points } });
    expect(fullMatchOf(rules('tournament'))).toBe(full);
    expect(fullMatchOf(rules('2p'))).toBe(full);
  });
});

describe('shownEconomy: the gold and XP a profile shows (#1983)', () => {
  const own = { gold: 120, xp: 1600 };
  it('a live view wins over the frozen local stats, pending included', () => {
    expect(shownEconomy({ gold: 4321, xp: 99, pending: 15 }, own)).toEqual({ gold: 4321, xp: 99, pending: 15 });
    expect(shownEconomy({ gold: 4321, xp: 99 }, own)).toEqual({ gold: 4321, xp: 99, pending: 0 });
  });
  it('a guest or the switch off shows the local stats, 0 without them', () => {
    expect(shownEconomy(null, own)).toEqual({ gold: 120, xp: 1600, pending: 0 });
    expect(shownEconomy(undefined, own)).toEqual({ gold: 120, xp: 1600, pending: 0 });
    expect(shownEconomy(null, undefined)).toEqual({ gold: 0, xp: 0, pending: 0 });
  });
});

it('2976 a match of a Bonus Run pays 1 gold and 3 XP per own point and 1 XP per smash, times the bot factor, and nothing for the win', () => {
  const run = (step: number, picks: string[] = []) => ({ v: 1 as const, step, picks });
  const game = (botLevel: number, own: number, smashes: number, r = run(1)) => awardFor({ winner: own === 5 ? 0 : 1, side: 0, sets: own === 5 ? [1, 0] : [0, 1], setScores: [[own, own === 5 ? 3 : 5]], smashes: [smashes, 9], target: 15, pointsToWin: 5, mode: 'bot', botLevel, run: r });
  expect([0, 1, 2].map(level => { const { gold, xp } = game(level, 5, 2); return [gold, xp]; })).toEqual([0, 1, 2].map(level => [Math.round(5 * BOT_FACTOR[level]!), Math.round(17 * BOT_FACTOR[level]!)]));
  expect(game(1, 3, 0)).toMatchObject({ gold: 3, xp: 9, goldSets: 0, goldGame: 0 });
  expect(game(1, 5, 0, run(3, ['start', 'start']))).toMatchObject({ gold: 3, xp: 9 });   // two points came with the bonus
  expect(game(1, 2, 0, run(3, ['start', 'start']))).toMatchObject({ gold: 0, xp: 0 });
});
