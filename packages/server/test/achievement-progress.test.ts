import { describe, expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS, type MatchTicketMode, type VerifiedResult } from '@wobble/shared';
import { ACH_TIERS, CANONICAL_VERSION, newProfileStats } from '@wobble/shared/match';
import {
  COUNTED, NOTHING_LOOKED_UP, advanceProgress, baselineOf, breaksStreak, progressSeats, publicStatsOf, reachedTier,
  type AchievementBaseline, type AchievementProgress, type ProgressRow, type TicketGap,
} from '../src/achievement-progress';
import type { StoredTicket } from '../src/match-store';

// Achievement progress on the server (#1481, option A): the server pays only the tiers its own counters reach, a frozen
// pre-cutover baseline plus the counters of verified tickets settled since. The uploaded statistics never pay.

const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
interface Play { mode?: MatchTicketMode; level?: number; turbo?: boolean; setsMode?: 1 | 3 | 5; custom?: typeof custom; side?: 0 | 1; issuedAt?: number }
const ticketOf = (id: string, p: Play = {}): StoredTicket => {
  const mode = p.mode ?? 'bot', issuedAt = p.issuedAt ?? 100;
  return {
    id, accountId: 'a', profileId: 'p1', opponentAccountId: mode === 'online' ? 'b' : null, ranked: false, opponentProfileId: mode === 'online' ? 'q1' : null,
    declared: { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '1970-01-01', weekly: '1969-12-29' } }, opponentDeclared: null,
    mode, rules: { mode, custom: p.custom ?? custom, turbo: p.turbo ?? false, setsMode: p.setsMode ?? 1, level: p.level ?? 1 }, seed: 5, initialFrame: 0, version: CANONICAL_VERSION,
    status: 'settled', digest0: null, digest1: null, pending: null, reason: null, detail: null, issuedAt, expiresAt: issuedAt + MATCH_TICKET_TTL_MS, closedAt: issuedAt + 50, result: null,
    checkpoints: [[], []], ends: [null, null], mutual: null, dueAt: null, joinedAt: null, seen: [null, null], received: [[], []], evidenceAt: null, diverged: null, closing: null, bracketId: null, event: null, career: null, startedAt: null,
  };
};
const won = (over: Partial<VerifiedResult> = {}): VerifiedResult => ({
  ticketId: 't', mode: 'bot', version: CANONICAL_VERSION, winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], touches: [30, 12], ticks: 100, playSeconds: 2, checksum: 1, ...over,
});
const lost = (over: Partial<VerifiedResult> = {}): VerifiedResult => won({ winner: 1, score: [3, 15], setScores: [[3, 15]], ...over });

/** Counts `n` settled tickets of profile p1 on side 0 (or `play.side`), in order, no gaps. */
function count(n: number, result: (i: number) => VerifiedResult, play: Play = {}, from: AchievementProgress | null = null): AchievementProgress | null {
  let p = from;
  for (let i = 0; i < n; i++) p = advanceProgress(p, ticketOf(`t${i}`, { ...play, issuedAt: 100 + i }), play.side ?? 0, result(i), null, false);
  return p;
}
const row = (progress: AchievementProgress | null, baseline: AchievementBaseline | null = null): ProgressRow => ({ baseline, progress });
const baseline = (stats: Record<string, unknown>, inventory: string[] = [], claims: Record<string, number> = {}): AchievementBaseline => baselineOf(
  [{ key: 'profile:p1', body: { id: 'p1', name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory }, updatedAt: 1 },
    { key: 'stats:p1', body: { ...stats, achClaims: claims }, updatedAt: 1 }], 'p1', 7);
const tier = (r: ProgressRow, id: string, purchased: string[] = [], found = NOTHING_LOOKED_UP) => reachedTier(r, purchased, id, found);

describe('1481 achievement progress: what the server counts', () => {
  it.each([
    ['cat', ['catears', 'catbody'], 'ball:yarn'],
    ['bee', ['beeantennae', 'beebody'], 'ball:honeycomb'],
    ['sunset DJ', ['headphones', 'equaliser'], 'ball:vinyl'],
    ['leprechaun', ['leprechaunhat', 'leprechaunsuit', 'color:Kleeblatt'], 'ball:luckycoin'],
  ])('counts the %s set without the ball it got after it went on sale (#2938)', (_, old, ball) => {
    const none: ProgressRow = { baseline: null, progress: null };
    expect(tier(none, 'sets', old)).toBe(1);
    expect(tier(none, 'sets', [...old, ball])).toBe(1);
    expect(tier(none, 'sets', [...old.slice(1), ball])).toBe(0);
  });

  // One case per countable achievement: the tickets that reach its first tier, and the same play one short of it.
  const cases: [string, (p: AchievementProgress | null) => AchievementProgress | null, (p: AchievementProgress | null) => AchievementProgress | null][] = [
    ['arenas', () => [0, 1, 2].reduce<AchievementProgress | null>((p, arena) => count(1, () => won(), { custom: { ...custom, on: true, arena } }, p), null), () => count(3, () => won())],
    ['games', () => count(10, () => lost()), () => count(9, () => lost())],
    ['wins', () => count(1, () => won()), () => count(1, () => lost())],
    ['points', () => count(7, () => won()), () => count(6, () => won())], // 15 points a win: 105 and 90
    ['touches', () => count(4, () => won()), () => count(3, () => won())], // 30 touches a win: 120 and 90
    ['smashes', () => count(25, () => won()), () => count(24, () => won())],
    ['smashgame', () => count(1, () => won({ smashes: [5, 0] })), () => count(3, () => won({ smashes: [4, 0] }))],
    ['streak', () => count(3, () => won()), () => count(5, i => (i === 2 ? lost() : won()))],
    ['bothard', () => count(1, () => won(), { level: 2 }), () => count(1, () => won(), { level: 1 })],
    ['shutouts', () => count(1, () => won({ score: [15, 0], setScores: [[15, 0]] })), () => count(1, () => won())],
    ['turbo', () => count(1, () => won(), { turbo: true }), () => count(1, () => lost(), { turbo: true })],
    ['bo3', () => count(1, () => won({ sets: [2, 0], setScores: [[15, 3], [15, 3]] }), { setsMode: 3 }), () => count(1, () => lost(), { setsMode: 3 })],
    ['onlinewins', () => count(1, () => won({ mode: 'online' }), { mode: 'online' }), () => count(1, () => won())],
    ['houserules', () => count(1, () => won(), { custom: { ...custom, on: true, gravity: 2 } }), () => count(1, () => won(), { custom: { ...custom, on: true } })],
    ['zero', () => count(1, () => lost({ score: [0, 15], setScores: [[0, 15]] })), () => count(1, () => lost())],
    ['time', () => count(2, () => won({ playSeconds: 1800 })), () => count(2, () => won({ playSeconds: 1799 }))],
  ];
  it('counts seeded standard arenas and the career opponent’s home arena once each', () => {
    let progress: AchievementProgress | null = null;
    for (const seed of [1, 10, 5]) {
      progress = advanceProgress(progress, { ...ticketOf(String(seed)), seed }, 0, won(), null, false);
    }
    expect(tier(row(progress), 'arenas')).toBe(0);
    const career = { ...ticketOf('ragnar'), career: { id: 'ragnar', next: true } };
    progress = advanceProgress(progress, career, 0, won(), null, false);
    expect(tier(row(progress), 'arenas')).toBe(1);
    expect(progress?.counters.secret).toMatchObject({ arena_city: 1, arena_canyon: 1, arena_snow: 1 });
  });
  it('joins distinct arenas across baseline and verified tickets, skipping repeats and early endings', () => {
    const base = baseline({ secret: { arena_beach: 1, arena_city: 1 } });
    const city = count(1, () => won(), { custom: { ...custom, on: true, arena: 1 } });
    expect(tier(row(city, base), 'arenas')).toBe(0);
    const moon = { custom: { ...custom, on: true, arena: 7 } };
    expect(tier(row(count(1, () => won({ ending: 'giveup', giver: 0 }), moon, city), base), 'arenas')).toBe(0);
    expect(tier(row(count(1, () => won(), moon, city), base), 'arenas')).toBe(1);
  });

  it('names every countable achievement once, and no others', () => {
    expect(cases.map(c => c[0]).sort()).toEqual(Object.keys(COUNTED).sort());
  });
  for (const [id, reach, miss] of cases) {
    it(`counts ${id} from verified tickets: the first tier is reached by its own play, not by one short of it`, () => {
      expect(tier(row(miss(null)), id)).toBe(0);
      expect(tier(row(reach(null)), id)).toBe(1);
    });
  }

  it('counts a Custom best of 3 with a 15:0 last set as a best-of-3 win, not as a shutout (#2712)', () => {
    const p = count(1, () => won({ score: [15, 0], sets: [2, 1], setScores: [[15, 10], [12, 15], [15, 0]] }), { custom: { ...custom, on: true, sets: 3 } });
    expect(p!.counters).toMatchObject({ bo3Wins: 1, shutouts: 0 });
  });
  it('counts the points of every set of a finished match (#2789)', () => {
    const result = (mode: MatchTicketMode) => won({ mode, score: [15, 13], sets: [2, 1], setScores: [[15, 12], [9, 15], [15, 13]] });
    for (const mode of ['bot', 'online'] as const) for (const side of [0, 1] as const) {
      if (mode === 'bot' && side === 1) continue;
      expect(count(1, () => result(mode), { mode, setsMode: 3, side })!.counters.points, `${mode} side ${side}`).toBe(side === 0 ? 39 : 40);
    }
  });

  it('counts the seat\'s own side: an online ticket won by side 1 counts for the profile on side 1', () => {
    const p = advanceProgress(null, ticketOf('o', { mode: 'online' }), 1, won({ mode: 'online', winner: 1, score: [3, 15], setScores: [[3, 15]] }), null, false);
    expect(tier(row(p), 'onlinewins')).toBe(1);
    expect(tier(row(p), 'wins')).toBe(1);
  });

  it('counts no touches for a result without them (AFK and departure endings, older results)', () => {
    const p = count(4, () => won({ touches: undefined }));
    expect(p!.counters.touches).toBe(0);
    expect(p!.counters.games).toBe(4);
  });

  it('counts no rally, comeback or clean win for results without those facts, and nothing only the game can report', () => {
    const p = count(30, () => won({ smashes: [9, 0] }), { level: 2 });
    // settleVerified reads absent faults as 0: a won match must not raise clean (relay of #1481).
    expect(p!.counters).toMatchObject({ cleanWins: 0, comebacks: 0, longestRally: 0 });
    for (const id of ['rally', 'comebacks', 'clean', 'tours', 'reactions', 'replays', 'screensaver', 'invites', 'rematch', 'newsreader', 'owl', 'sun', 'polyglot', 'credits']) {
      expect(tier(row(p), id)).toBe(0);
    }
  });
});

describe('1481 achievement progress: baseline and counters together', () => {
  it('adds the counters to the frozen baseline for a sum, and takes the larger of the two for a best value', () => {
    const b = baseline({ games: 8, smashes: 20, maxSmashGame: 4, bestStreak: 2 });
    const p = count(2, () => won({ smashes: [3, 0] }));
    expect(tier(row(null, b), 'games')).toBe(0);
    expect(tier(row(p, b), 'games')).toBe(1); // 8 + 2
    expect(tier(row(p, b), 'smashes')).toBe(1); // 20 + 6
    expect(tier(row(p, b), 'smashgame')).toBe(0); // max(4, 3)
    expect(tier(row(p, b), 'streak')).toBe(0); // max(2, 2)
  });

  it('never adds the baseline to a value the server measures itself, but keeps the tiers it reached alone (#2937)', () => {
    const b = baseline({ longestRally: 25, secret: { reactions: 150, sun: 0 }, comebacks: 1 });
    const p = count(5, () => won());
    expect(['rally', 'comebacks', 'goldearned'].map(id => tier(row(p, b), id))).toEqual([2, 1, 0]);
    expect(tier(row(p, b), 'reactions'), 'expected the account to decide a reported tier (AccountClaims.kept)').toBe(0);
    expect(['rally', 'reactions', 'comebacks'].map(id => tier(row(p, null), id))).toEqual([0, 0, 0]);
    const facts = count(2, i => won({ longest: 12 - i, deficits: [5, 0], faults: [i, 0] }));
    expect(facts!.counters).toMatchObject({ longestRally: 12, comebacks: 2, cleanWins: 1 });
    expect(['rally', 'comebacks', 'clean'].map(id => tier(row(facts, null), id))).toEqual([1, 1, 1]);
    expect(count(1, () => lost({ longest: 30, deficits: [9, 0], faults: [0, 0] }))!.counters).toMatchObject({ longestRally: 30, comebacks: 0, cleanWins: 0 });
    // An AFK or departure ending is a win, but only its rally counts, as on the client.
    expect(count(1, () => won({ mode: 'online', ending: 'departure', longest: 11 }), { mode: 'online' })!.counters).toMatchObject({ wins: 1, longestRally: 11, comebacks: 0, cleanWins: 0 });
    expect(['tours', 'goldearned', 'invites', 'rematch'].map(id => tier(row(null, b), id, [], { tours: 5, goldearned: 500, invites: 5, rematch: 1 }))).toEqual([2, 1, 1, 1]);
    expect(tier(row(p, b), 'sun')).toBe(0);
  });

  it('reads the inventory achievements from the baseline inventory and the booked purchases, each item once', () => {
    const b = baseline({}, ['cap:rot', 'cap:gelb']);
    expect(tier(row(null, b), 'wardrobe')).toBe(0);
    expect(tier(row(null, b), 'wardrobe', ['cap:rot', 'sunglasses:gelb', 'headband:rot'])).toBe(0);
    expect(tier(row(null, b), 'wardrobe', ['sunglasses:gelb', 'headband:rot', 'spacesuit'])).toBe(1);
    expect(tier(row(null, null), 'wardrobe', ['cap:rot', 'cap:gelb', 'sunglasses:gelb', 'headband:rot', 'spacesuit'])).toBe(1);
  });

  it('keeps the claims of before the cutover in the baseline', () => {
    const b = baseline({ games: 60 }, [], { games: 1 });
    expect(b.claims).toEqual({ games: 1 });
    expect(tier(row(null, b), 'games')).toBe(2);
  });

  it('reads a fresh profile for a missing or unreadable stats document', () => {
    const b = baselineOf([], 'p1', 7);
    expect(b).toMatchObject({ inventory: [], claims: {}, at: 7 });
    for (const a of ACH_TIERS) expect(tier(row(null, b), a.id)).toBe(0);
    expect(b.stats).toEqual(baselineOf([{ key: 'stats:p1', body: 'junk', updatedAt: 1 }], 'p1', 7).stats);
    expect(b.stats.games).toBe(newProfileStats().games);
  });
});

describe('1481 achievement progress: seats', () => {
  it('counts a ticket once per (account, profile), from side 0, when one profile held both seats', () => {
    const both = { ...ticketOf('x', { mode: 'online' }), opponentAccountId: 'a', opponentProfileId: 'p1' };
    expect(progressSeats(both)).toEqual([['a', 'p1', 0]]);
    expect(progressSeats(ticketOf('y', { mode: 'online' }))).toEqual([['a', 'p1', 0], ['b', 'q1', 1]]);
  });
  it('1496 leaves out each held seat; no hold counts both', () => {
    const t = ticketOf('h', { mode: 'online' });
    expect(progressSeats(t, [false, true])).toEqual([['a', 'p1', 0]]);
    expect(progressSeats(t, [true, false])).toEqual([['b', 'q1', 1]]);
    expect(progressSeats(t, [true, true])).toEqual([]);
    expect(progressSeats(t, [false, false])).toEqual([['a', 'p1', 0], ['b', 'q1', 1]]);
    expect(progressSeats(t, null)).toEqual([['a', 'p1', 0], ['b', 'q1', 1]]);
  });
});

describe('1481 achievement progress: the streak and tickets that never settle', () => {
  const gap = (id: string, issuedAt: number, status: TicketGap['status'], reason: TicketGap['reason'] = null): TicketGap => ({ id, issuedAt, status, reason, mode: 'bot', startedAt: issuedAt, playtest: false });

  it('breaks the streak when a ticket issued between the last counted one and this one did not settle (a dropped losing log)', () => {
    const two = count(2, () => won()); // through 101
    const t = ticketOf('t9', { issuedAt: 120 });
    expect(breaksStreak(two, t, [gap('open', 110, 'open')], 0)).toBe(true);
    expect(breaksStreak(two, t, [gap('rej', 110, 'rejected')], 0)).toBe(true);
    expect(breaksStreak(two, t, [{ ...gap('playtest', 110, 'open'), playtest: true }], 0), 'a left playtest (#2982)').toBe(false);
    expect(breaksStreak(two, t, [gap('void', 110, 'void', 'diverged')], 0)).toBe(true);
    const broken = advanceProgress(two, t, 0, won(), null, true);
    expect(broken!.counters.streak).toBe(1);
    expect(broken!.counters.bestStreak).toBe(2);
    expect(tier(row(broken), 'streak')).toBe(0);
  });

  it('breaks the streak at a ticket that settles after a later one was counted: held logs cannot reorder the streak', () => {
    // W0 (100) and a loss L (101) held open; W1 (102), W2 (103) settle; then W0 settles late. Issue order gives a best of 2.
    let p = advanceProgress(null, ticketOf('w1', { issuedAt: 102 }), 0, won(), null, false);
    p = advanceProgress(p, ticketOf('w2', { issuedAt: 103 }), 0, won(), null, breaksStreak(p, ticketOf('w2', { issuedAt: 103 }), [], 0));
    const late = ticketOf('w0', { issuedAt: 100 });
    expect(breaksStreak(p, late, [gap('l', 101, 'open')], 0)).toBe(true);
    expect(breaksStreak(p, late, [], 0)).toBe(true);
    expect(tier(row(advanceProgress(p, late, 0, won(), null, breaksStreak(p, late, [], 0)), null), 'streak')).toBe(0);
  });

  it('orders tickets by issue time, then id: a ticket issued in the same millisecond as the last counted one is in the gap or out of order', () => {
    // Counted: t0 (100), then 'm' (101). Through is (101, 'm').
    const p = advanceProgress(count(1, () => won()), ticketOf('m', { issuedAt: 101 }), 0, won(), null, false);
    expect(p!.through).toEqual({ at: 101, id: 'm' });
    expect(breaksStreak(p, ticketOf('z', { issuedAt: 102 }), [gap('n', 101, 'open')], 0)).toBe(true); // same ms, after 'm': in the gap
    expect(breaksStreak(p, ticketOf('z', { issuedAt: 102 }), [gap('a', 101, 'open')], 0)).toBe(false); // same ms, before 'm': counted range
    expect(breaksStreak(p, ticketOf('a', { issuedAt: 101 }), [], 0)).toBe(true); // same ms, before 'm': settles out of order
    expect(breaksStreak(p, ticketOf('n', { issuedAt: 101 }), [gap('mm', 101, 'open')], 0)).toBe(true); // same ms, between 'm' and 'n'
    expect(breaksStreak(p, ticketOf('n', { issuedAt: 101 }), [gap('o', 101, 'open')], 0)).toBe(false);
  });

  it('keeps the streak for settled tickets, server-side voids, tickets outside the gap and the first counted ticket', () => {
    const two = count(2, () => won());
    const t = ticketOf('t9', { issuedAt: 120 });
    expect(breaksStreak(two, t, [gap('s', 110, 'settled'), gap('v', 111, 'void', 'version'), gap('i', 112, 'void', 'interrupted'), gap('r', 113, 'void', 'released')], 0)).toBe(false);
    expect(breaksStreak(two, t, [gap('old', 90, 'open'), gap('later', 130, 'open'), gap('t9', 120, 'open')], 0)).toBe(false);
    expect(breaksStreak(null, t, [gap('before', 50, 'open')], 0)).toBe(false);
    expect(tier(row(advanceProgress(two, t, 0, won(), null, false)), 'streak')).toBe(1);
  });
});

describe('2325 the public statistics of a profile', () => {
  const stats = (o: Partial<ReturnType<typeof newProfileStats>>) => ({ ...newProfileStats(), ...o });
  const counted = (o: Partial<ReturnType<typeof newProfileStats>>): AchievementProgress => ({ counters: stats(o), through: { at: 1, id: 't' } });
  const baseline = (o: Partial<ReturnType<typeof newProfileStats>>): AchievementBaseline => ({ stats: stats(o), inventory: [], claims: {}, at: 0 });

  it('is all zeros for a profile with neither baseline nor counters', () => {
    expect(publicStatsOf({ baseline: null, progress: null })).toEqual({ matches: 0, wins: 0, bestStreak: 0, onlineWins: 0, smashes: 0, seconds: 0 });
  });

  it('adds the counters to the baseline and takes the longer of the two best streaks, as the achievements do', () => {
    const row: ProgressRow = {
      baseline: baseline({ games: 40, wins: 25, bestStreak: 6, onlineWins: 9, smashes: 120, seconds: 7200 }),
      progress: counted({ games: 5, wins: 4, bestStreak: 4, onlineWins: 2, smashes: 11, seconds: 600 }),
    };
    expect(publicStatsOf(row)).toEqual({ matches: 45, wins: 29, bestStreak: 6, onlineWins: 11, smashes: 131, seconds: 7800 });
    expect(publicStatsOf({ baseline: null, progress: counted({ games: 3, bestStreak: 3 }) })).toMatchObject({ matches: 3, bestStreak: 3 });
    expect(COUNTED.streak).toBe('max');
  });

  it('gives whole, non-negative numbers for odd stored values', () => {
    const row: ProgressRow = { baseline: baseline({ seconds: 12.7, games: -3 }), progress: null };
    expect(publicStatsOf(row)).toMatchObject({ seconds: 12, matches: 0 });
  });

  it('never gives more wins than matches, so no win rate shows over 100 %, even from a frozen baseline that holds more', () => {
    const row: ProgressRow = { baseline: baseline({ games: 10, wins: 14 }), progress: counted({ games: 2, wins: 1 }) };
    expect(publicStatsOf(row)).toMatchObject({ matches: 12, wins: 12 });
    expect(publicStatsOf({ baseline: baseline({ games: 0, wins: 3 }), progress: null })).toMatchObject({ matches: 0, wins: 0 });
  });
});

describe('2926 achievements of a ranked match', () => {
  it('a Turbo win counts what a Classic win counts, and one Turbo win more', () => {
    const progress = (turbo: boolean) => advanceProgress(null, { ...ticketOf('r', { mode: 'online', turbo }), ranked: true }, 0, won({ mode: 'online' }), null, false)!;
    const classic = progress(false), turbo = progress(true);
    expect(classic.counters).toMatchObject({ onlineWins: 1, turboWins: 0 });
    expect(turbo).toEqual({ ...classic, counters: { ...classic.counters, turboWins: 1 } });
  });
});
