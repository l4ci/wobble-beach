import { PLAYTEST_RULES } from '../../../src/game/playtest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { onlineTeam } from '../../../src/config/team';
import { onlineTeamMatch } from '../../../src/game/team-match';
import type { ScoredAfk } from '../../../src/game/online-terminal';
import { levelFor, levelRewards } from '../../../src/profile/economy';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { selectPlaytest, selectTrial } from '../../../src/game/playtest';
import { createMatchSettlement, type MatchEnd } from '../../../src/app/match-settlement';
import type { ScoredDeparture } from '../../../src/game/online-terminal';
import { createSettlement } from '../../../src/app/settlement';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { ruleInputs } from '../../../src/game/session';
import { gameResultOf, matchResultOf } from '../../../src/profile/canonical-match';
import { gameAwards } from '../../../src/profile/economy';
import type { Side } from '../../../src/sim/types';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { normProfile } from '../../../src/storage/profile-codec';
import { newProfileStats } from '../../../src/profile/model';
import type { OnlineEndReason, OnlineView } from '../../../src/config/online-view';
import { endModel } from '../../../src/ui/screens/online-end';
import { countedOnlineResult } from '../../../src/config/online-result';
import { BRACKET, BRACKET_UNPAID, RANKED, UNRATED } from '../../../src/config/match-policy';
import { settleVerified } from '../../../src/profile/canonical-match';
import type { Phase } from '../../../src/sim/types';
import type { ServerEconomy } from '../../../src/app/economy-port';
import { economyPortOf } from './support/economy-port';

const TEAM_RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, moves: MOVES_STANDARD, team: onlineTeam(1, { seats: [0, 1], level: 1 }) };
const lg = (xp: number) => levelRewards(1, levelFor(xp)).gold;

function fixture(server?: ServerEconomy) {
  const S = createAppState({ createFxState, rng: seededRng(1) }).session;
  const repo = new MemoryRepository(() => 'profile');
  const mine = normProfile({ name: 'AFK', color: 'Blau', country: 'DE' }, () => 'mine')!;
  S.profile = mine; S.profiles = [mine]; S.stats[mine.id] = newProfileStats();
  S.mode = 'online'; S.online.side = 0;
  S.online.rules = { mode: 'online', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: false } };
  S.match.stats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
  S.match.playSeconds = 61;
  const announceUnlocks = vi.fn(), refreshProfileButton = vi.fn(), saveProfile = vi.fn();
  const hour = vi.fn(() => 12), reportSave = vi.fn();
  const economy = economyPortOf({ S, persistence: { saveProfile, saveStatsOf: vi.fn() }, server });
  const booking = createSettlement({ session: S, repo, hour, reportSave, saveProfile, announceUnlocks, refreshProfileButton, economy });
  const afterPlayed = vi.fn(), afterDeparture = vi.fn(), announceUnsaved = vi.fn();
  const settlement = createMatchSettlement({
    session: S, repo, reportSave, settlement: booking, afterPlayed, givenUpSeats: () => [], afterGivenUp: vi.fn(), afterDeparture, forfeitFull: () => true,
    // The played seats as profile-service builds them: this device's profile at its side.
    playedSeats: (winner, stats) => {
      const finished = { winner, state: S.match, stats }, played = { mode: S.mode, rules: ruleInputs(S), botLevel: 1 };
      const side = (S.mode === 'online' ? S.online.side : 0) as Side, base = gameAwards(gameResultOf(finished, played), [side === 0, side === 1], [false, false])[side];
      return base ? [{ p: S.profile!, side, input: { kind: 'game' as const, result: matchResultOf(finished, played), base, full: true } }] : [];
    },
    schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
    now: () => Date.now(), announceUnsaved,   // the fake timers drive both clocks
  });
  return { S, repo, mine, settlement, announceUnlocks, refreshProfileButton, saveProfile, hour, reportSave, afterPlayed, afterDeparture, announceUnsaved };
}

/** The game's end event of an AFK or departure outcome. */
const endOf = (o: ScoredAfk | ScoredDeparture): MatchEnd => (o.kind === 'departure' ? { kind: 'departure', outcome: o } : { kind: 'afk', outcome: o });

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.restoreAllMocks(); vi.useRealTimers(); });

// Every reason owns a row: a new terminal must classify the board and the held streak together.
const endCases = {
  over: [{ winner: 0 }, { winner: 1, court: 1 }, { winner: null, court: null }],
  forfeit: [{ winner: 0, end: { forfeitWinner: 0 } }, { winner: 1, end: { forfeitWinner: 1 } }, { winner: null }],
  afk: [
    { winner: 1, end: { afkEnd: { kind: 'scored', winner: 1, basis: 'points', sets: [0, 0], score: [3, 7] } } },
    { winner: null, end: { afkEnd: { kind: 'unscored', reason: 'untouched' } } },
    { winner: null, end: { afkEnd: { kind: 'unscored', reason: 'simultaneous' } } },
    { winner: null },
  ],
  left: [{ winner: 0, end: { departureEnd: { winner: 0, sets: [0, 0], score: [3, 7] } } }, { winner: null }],
  gaveUp: [{ winner: 1, end: { departureEnd: { winner: 1, sets: [0, 0], score: [3, 7] } } }, { winner: null }],
  peerGaveUp: [{ winner: 0, end: { departureEnd: { winner: 0, sets: [0, 0], score: [3, 7] } } }, { winner: null }],
  disconnected: [{ winner: 1, end: { departureEnd: { winner: 1, sets: [0, 0], score: [3, 7] } } }, { winner: null }],
  scoreless: [{ winner: null }], simultaneous: [{ winner: null }], desync: [{ winner: null }], abandoned: [{ winner: null }],
} satisfies Record<OnlineEndReason, { winner: 0 | 1 | null; court?: 0 | 1 | null; end?: Partial<OnlineView> }[]>;

describe('one counted result for the end board and streak tracking', () => {
  it.each([['an online playtest (#2982)', PLAYTEST_RULES], ['two against two (#3000)', TEAM_RULES]])('%s leaves the stored win streak alone, also when the page closes during it', async (_, rules) => {
    const { S, repo, mine, settlement } = fixture();
    S.stats[mine.id].rewardStreak = 7; await repo.saveStats(mine.id, S.stats[mine.id]);
    S.online.rules = rules; S.online.team = rules.team ? onlineTeamMatch(rules.team, ['Orange', 'Blau'], [mine, mine], 'Bot') : null; S.online.phase = 'playing'; S.match.score = [0, 1];
    expect(await settlement.observe()).toBe(false);
    expect([S.stats[mine.id].rewardStreak, (await repo.loadStats(mine.id))?.rewardStreak]).toEqual([7, 7]);
  });
  for (const [reason, cases] of Object.entries(endCases)) for (const [index, entry] of cases.entries()) {
    const c: { winner: 0 | 1 | null; court?: 0 | 1 | null; end?: Partial<OnlineView> } = entry;
    it.each([0, 1] as const)(`${reason} outcome ${index}, local side %i`, async side => {
      const { S, repo, mine, settlement, reportSave } = fixture();
      S.online.side = side; S.online.phase = 'playing';
      S.stats[mine.id].rewardStreak = 7; S.match.score = [0, 1];
      await settlement.observe();
      expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0 });
      const court = c.court === undefined ? 0 : c.court;
      S.match.phase = court === null ? 'play' : 'over'; S.match.sets = court === 1 ? [0, 1] : [1, 0];
      Object.assign(S.online, { phase: 'ended', endReason: reason, ...c.end });
      expect(countedOnlineResult(S.online, court)).toMatchObject({ reason, winner: c.winner });
      const board = endModel('online', S.online, undefined, false, court);
      expect(board.result).toBe(c.winner === null ? 'void' : c.winner === side ? 'win' : 'loss');
      expect(board.played).toBe(reason === 'over' && c.winner !== null);
      reportSave.mockClear();
      expect(await settlement.observe()).toBe(c.winner === null);
      expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: c.winner === null ? 7 : 0 });
      expect(reportSave).toHaveBeenCalledTimes(c.winner === null ? 1 : 0);
      expect(await settlement.observe()).toBe(false); // restoring consumes the hold
      expect(reportSave).toHaveBeenCalledTimes(c.winner === null ? 1 : 0);
    });
  }

  it('only restores an ended online match with a hold for the same identity', async () => {
    const { S, repo, mine, settlement } = fixture();
    S.online.phase = 'playing'; S.stats[mine.id].rewardStreak = 7; S.match.score = [0, 1];
    await settlement.observe();
    S.online.endReason = 'desync';
    expect(await settlement.observe()).toBe(false); // still playing
    S.online.phase = 'ended'; S.mode = 'bot';
    expect(await settlement.observe()).toBe(false);
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0 });
    S.mode = 'online'; S.matchIdentity++;
    expect(await settlement.observe()).toBe(false);
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0 });
  });

  it('tells the streak it holds back, for this match only (#2964)', async () => {
    const { S, mine, settlement } = fixture();
    S.online.phase = 'playing'; S.stats[mine.id].rewardStreak = 7;
    await settlement.observe();
    expect(settlement.heldStreak()).toBeNull();   // no point yet, so nothing is held
    S.match.score = [0, 1];
    await settlement.observe();
    expect(settlement.heldStreak()).toBe(7);
    S.matchIdentity++;
    expect(settlement.heldStreak()).toBeNull();
  });
});

describe('AFK settlement through injected dependencies', () => {
  it.each(['scored', 'departure'] as const)('uses the pinned weekend factor for %s settlement after Monday begins', async kind => {
    vi.setSystemTime(new Date('2026-11-30T00:00:01Z'));
    const ordinary = fixture(), weekend = fixture();
    weekend.S.weekendFactor = 2;
    const evidence = { sets: [0, 0] as [number, number], score: [8, 3] as [number, number], setScores: [] };
    const outcome = kind === 'scored'
      ? { kind, id: '77:weekend', winner: 0 as const, basis: 'points' as const, evidence }
      : { kind, id: '77:weekend', winner: 0 as const, evidence };
    await ordinary.settlement.end(endOf(outcome));
    await weekend.settlement.end(endOf(outcome));
    const base = ordinary.S.lastAwards[0]!;
    expect(weekend.S.lastAwards[0]).toMatchObject({ xp: base.xp * 2, gold: base.gold * 2, weekendExtraXp: base.xp, weekendExtraGold: base.gold });
    expect(await weekend.settlement.end(endOf(outcome))).toBe('duplicate');
  });

  it('1997 a live profile keeps the server gold, XP and items; games and wins still count', async () => {
    const live: ServerEconomy = { mode: () => 'live', account: () => null, view: () => null, command: async () => ({ kind: 'failed' }), visit: async () => undefined, quests: () => undefined, signedIn: () => true };
    const { S, mine, settlement } = fixture(live);
    Object.assign(S.stats[mine.id], { gold: 100, xp: 40 });
    const inventory = [...mine.inventory];
    expect(await settlement.end(endOf({ kind: 'scored', id: '77:live', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } }))).toBe('settled');
    expect(S.stats[mine.id]).toMatchObject({ gold: 100, xp: 40, games: 1, wins: 1, afkReceipts: ['77:live'] });
    expect(mine.inventory).toEqual(inventory);
  });

  it('credits the device profile and publishes only after the stats write succeeds', async () => {
    const { S, repo, mine, settlement, announceUnlocks, refreshProfileButton, hour } = fixture();
    const save = repo.saveStats.bind(repo);
    vi.spyOn(repo, 'saveStats').mockImplementationOnce(async (id, st) => {
      await new Promise(resolve => setTimeout(resolve, 100));
      return save(id, st);
    });
    const recorded = settlement.end(endOf({ kind: 'scored', id: '77:1', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } }));
    expect(S.lastAwards).toEqual([null, null]);
    expect(announceUnlocks).not.toHaveBeenCalled();
    expect(refreshProfileButton).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(await recorded).toBe('settled');
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, wins: 1, xp: 100, afkReceipts: ['77:1'] });
    expect(S.lastAwards[0]).toMatchObject({ xp: 100, gold: 20 });
    expect(S.lastAwards[1]).toBeNull();
    expect(announceUnlocks).toHaveBeenCalledTimes(1);
    expect(refreshProfileButton).toHaveBeenCalledTimes(1);
    expect(hour).toHaveBeenCalledTimes(1);
  });

  it('credits a departure win at the real score once, including after reload', async () => {
    const { S, repo, mine, settlement } = fixture();
    S.stats[mine.id].rewardStreak = 2;
    const outcome = { kind: 'departure' as const, id: '77:departure', winner: 0 as const, evidence: { sets: [0, 0] as [number, number], score: [1, 3] as [number, number], setScores: [] } };
    expect(await settlement.end(endOf(outcome))).toBe('settled');
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, wins: 1, rewardStreak: 3, xp: 112, gold: 54, afkReceipts: ['77:departure'] });
    expect(S.lastAwards[0]).toMatchObject({ xp: 112, gold: 14, goldPoints: 1, goldSets: 0, goldGame: 10 });
    expect(await settlement.end(endOf(outcome))).toBe('duplicate');
    const reboot = fixture();
    reboot.S.stats[reboot.mine.id] = await repo.loadStats(mine.id);
    expect(await reboot.settlement.end(endOf(outcome))).toBe('duplicate');
    expect(reboot.S.stats[reboot.mine.id]).toMatchObject({ games: 1, xp: 112, rewardStreak: 3 });
  });

  it('does not count a finished set twice when the opponent leaves during its break', async () => {
    const { S, repo, mine, settlement } = fixture();
    S.match.phase = 'setend';
    S.match.score = [15, 8]; S.match.sets = [1, 0]; S.match.setScores = [[15, 8]];
    await settlement.end(endOf({ kind: 'departure', id: '77:departure', winner: 0, evidence: { sets: [1, 0], score: [15, 8], setScores: [[15, 8]] } }));
    expect(await repo.loadStats(mine.id)).toMatchObject({ points: 15, pointsAgainst: 8, xp: 114, gold: 70 });
    expect(S.lastAwards[0]).toMatchObject({ goldPoints: 15, goldSets: 5, goldGame: 10 });
  });

  it.each([[0, 114, 20], [1, 58, 8]] as const)('2869 does not count a finished set twice when the match ends for inactivity during its break (side %i)', async (side, xp, gold) => {
    const { S, settlement } = fixture();
    S.online.side = side;
    S.match.phase = 'setend';
    S.match.stats.smashes = [2, 1];
    S.match.score = [15, 8]; S.match.sets = [1, 0]; S.match.setScores = [[15, 8]];
    await settlement.end(endOf({ kind: 'scored', id: '77:break', winner: 0, basis: 'sets', evidence: { sets: [1, 0], score: [15, 8], setScores: [[15, 8]] } }));
    expect(S.lastAwards[side]).toMatchObject({ xp, gold });
  });

  it('keeps claims and pending retries isolated between instances', async () => {
    const a = fixture(), b = fixture();
    vi.spyOn(a.repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' });
    const outcome: ScoredAfk = { kind: 'scored', id: '77:1', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } };
    expect(await a.settlement.end(endOf(outcome))).toBe('retrying');
    expect(b.settlement.settled()).toBe(false);
    expect(await b.settlement.end(endOf(outcome))).toBe('settled');
    expect(a.S.lastAwards).toEqual([null, null]);
    await vi.advanceTimersByTimeAsync(2000);
    for (const ctx of [a, b]) {
      expect(await ctx.repo.loadStats(ctx.mine.id)).toMatchObject({ games: 1, xp: 100, afkReceipts: ['77:1'] });
      expect(ctx.announceUnlocks).toHaveBeenCalledTimes(1);
      expect(ctx.settlement.settled()).toBe(true);
    }
  });
});

describe('282 scored AFK result records real partial-match credit exactly once', () => {
  type Afk = ScoredAfk;
  let ctx: ReturnType<typeof fixture>;
  const outcome = (over: Partial<Afk> & { evidence?: Afk['evidence'] } = {}): Afk => ({
    kind: 'scored', id: '77:1', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] }, ...over,
  } as Afk);
  const online = (side: 0 | 1, custom = false) => {
    const { S } = ctx;
    const mine = addProfile('Afk' + side);
    S.mode = 'online'; S.online.side = side;
    S.online.rules = { mode: 'online', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: custom } };
    S.match.stats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
    S.match.playSeconds = 61;
    S.lastAwards = [null, null];
    return mine;
  };
  beforeEach(() => { ctx = fixture(); });
  function addProfile(name: string) {
    const { S } = ctx;
    const p = normProfile({ name, color: 'Blau', country: 'DE' }, () => 'profile' + S.profiles.length)!;
    S.profile = p; S.profiles.push(p); S.stats[p.id] = newProfileStats();
    return p;
  }

  it('8-3 before any completed set: the winner gets 100 XP and the 20 gold floor, nothing else is invented', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0);
    await settlement.end(endOf(outcome()));
    const expected = { games: 1, wins: 1, losses: 0, points: 8, pointsAgainst: 3, smashes: 2, touches: 9, xp: 100, gold: 20 + lg(100), afkReceipts: ['77:1'], shutouts: 0, bo3Wins: 0, cleanWins: 0, comebacks: 0, turboWins: 0, streak: 1, bestStreak: 1, rewardStreak: 1 };
    expect(S.stats[mine.id]).toMatchObject(expected);
    expect(await repo.loadStats(mine.id)).toMatchObject(expected);
    expect(S.lastAwards[0]).toMatchObject({ xp: 100, gold: 20, xpBefore: 0, xpAfter: 100 });
    expect(S.lastAwards[1]).toBeNull();
  });

  it('1048 a custom 5-point AFK win scales the flat XP and leaves the reward streak alone', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0, true);
    S.online.rules.custom.points = 5;
    Object.assign(S.stats[mine.id], { rewardStreak: 3 });
    await settlement.end(endOf(outcome({ evidence: { sets: [0, 0], score: [4, 1], setScores: [] } })));
    // 4 points * 2 + 2 smashes * 2 + (40 + 40) * 5/15 = 38.67
    expect(S.lastAwards[0]).toMatchObject({ xp: 39 });
    expect(S.lastAwards[0]!.streakCount).toBeUndefined();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 3 });
  });

  it('an AFK win advances the win streaks like a normal online win; the AFK loss resets them like a normal loss', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0);
    Object.assign(S.stats[mine.id], { streak: 2, bestStreak: 5, rewardStreak: 3 });
    await settlement.end(endOf(outcome()));
    expect(await repo.loadStats(mine.id)).toMatchObject({ streak: 3, bestStreak: 5, rewardStreak: 4 });
    const idle = online(1);
    Object.assign(S.stats[idle.id], { streak: 4, bestStreak: 6, rewardStreak: 2 });
    S.matchIdentity++;
    await settlement.end(endOf(outcome({ id: '77:9', winner: 0 })));
    expect(await repo.loadStats(idle.id)).toMatchObject({ streak: 0, bestStreak: 6, rewardStreak: 0 });
  });

  it('508 an AFK win pays the streak award on top of the base (20-gold floor inside the base) and shows it in the view', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0);
    S.stats[mine.id].rewardStreak = 3;   // this win is the 4th: 1.4x
    await settlement.end(endOf(outcome()));
    expect(await repo.loadStats(mine.id)).toMatchObject({ xp: 140, gold: 28 + lg(140), rewardStreak: 4 });
    expect(S.lastAwards[0]).toMatchObject({ xp: 140, gold: 28, xpBefore: 0, xpAfter: 140, streakCount: 4, streakTenths: 14, streakExtraXp: 40, streakExtraGold: 8 });
  });

  it('508 an AFK loss pays no streak award and resets the reward streak', async () => {
    const { S, settlement } = ctx;
    const mine = online(1);
    S.stats[mine.id].rewardStreak = 5;
    await settlement.end(endOf(outcome({ winner: 0, evidence: { sets: [1, 0], score: [3, 8], setScores: [[15, 9]] } })));
    expect(S.stats[mine.id]).toMatchObject({ xp: 76, gold: 9, rewardStreak: 0 });
    expect(S.lastAwards[1]!.streakCount).toBeUndefined();
  });

  it('the idle side keeps completed-set gold only and still records the loss', async () => {
    const { S, settlement } = ctx;
    const mine = online(1);
    await settlement.end(endOf(outcome({ winner: 0, evidence: { sets: [1, 0], score: [3, 8], setScores: [[15, 9]] } })));
    expect(S.stats[mine.id]).toMatchObject({ games: 1, wins: 0, losses: 1, points: 17, pointsAgainst: 18, xp: 17 * 2 + 1 * 2 + 40, gold: 9 });
    expect(S.lastAwards[1]).toMatchObject({ xp: 76, gold: 9 });
  });

  it('a duplicate or reloaded delivery credits nothing more; the opponent profile is never touched', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0);
    const other = addProfile('Other');
    S.profile = mine; S.online.side = 0;
    const otherBefore = structuredClone(S.stats[other.id]);
    const save = vi.spyOn(repo, 'saveStats');
    await settlement.end(endOf(outcome()));
    await settlement.end(endOf(outcome()));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toBe(mine.id);
    // Reload: a fresh service instance receives the stored document with its receipt.
    const reloaded = fixture();
    reloaded.S.profile = mine;
    reloaded.S.stats[mine.id] = await repo.loadStats(mine.id);
    const reloadedSave = vi.spyOn(reloaded.repo, 'saveStats');
    expect(await reloaded.settlement.end(endOf(outcome()))).toBe('duplicate');
    expect(reloadedSave).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(1);
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, xp: 100, gold: 20 + lg(100) });
    expect(S.stats[other.id]).toEqual(otherBefore);
  });

  it('a failed write is retried with the same candidate, never applied twice, and announced only once saved', async () => {
    const { S, repo, settlement, announceUnlocks, refreshProfileButton, reportSave } = ctx;
    const mine = online(0);
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' });
    await settlement.end(endOf(outcome()));
    expect(S.lastAwards).toEqual([null, null]);
    expect(announceUnlocks).not.toHaveBeenCalled();
    expect(refreshProfileButton).not.toHaveBeenCalled();
    expect((await repo.loadStats(mine.id)).afkReceipts).toBeUndefined();
    expect(await settlement.end(endOf(outcome()))).toBe('duplicate');   // a redelivery must not apply it again either
    await vi.advanceTimersByTimeAsync(1999);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][1]).toBe(save.mock.calls[0][1]);
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, wins: 1, xp: 100, gold: 20 + lg(100), afkReceipts: ['77:1'] });
    expect(S.stats[mine.id]).toMatchObject({ games: 1, xp: 100, gold: 20 + lg(100) });
    expect(S.lastAwards[0]).toMatchObject({ xp: 100, gold: 20 });
    await vi.advanceTimersByTimeAsync(10000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(announceUnlocks).toHaveBeenCalledTimes(1);
    expect(refreshProfileButton).toHaveBeenCalledTimes(1);
    expect(reportSave).toHaveBeenCalledTimes(1);   // the retry reports nothing more
  });

  it('AC-2 keeps retrying through a long storage outage and shows the end card once the write lands', async () => {
    const { S, repo, settlement, announceUnlocks } = ctx;
    const mine = online(0);
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValue({ ok: false, reason: 'local' });
    expect(await settlement.end(endOf(outcome()))).toBe('retrying');
    await vi.advanceTimersByTimeAsync(60000);   // storage stays down for a minute
    expect(S.stats[mine.id]).toMatchObject({ games: 1, xp: 100, afkReceipts: ['77:1'] });
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 0, xp: 0 });
    expect(S.lastAwards).toEqual([null, null]);
    expect(announceUnlocks).not.toHaveBeenCalled();
    save.mockRestore();   // storage is back
    await vi.advanceTimersByTimeAsync(30000);
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, xp: 100, afkReceipts: ['77:1'] });
    expect(S.lastAwards[0]).toMatchObject({ xp: 100, gold: 20 });
    expect(announceUnlocks).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120000);
    expect(announceUnlocks).toHaveBeenCalledTimes(1);   // published once, no more writes pending
  });

  it('stops retrying when the credited profile document was removed', async () => {
    const { S, repo, settlement, announceUnlocks } = ctx;
    const mine = online(0);
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' });
    await settlement.end(endOf(outcome()));
    delete S.stats[mine.id];
    await vi.advanceTimersByTimeAsync(10000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(announceUnlocks).not.toHaveBeenCalled();
  });

  it('Custom rules pay the same XP and gold as Standard', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0, true);
    await settlement.end(endOf(outcome()));
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, wins: 1, points: 8, xp: 100, gold: 20 + lg(100), afkReceipts: ['77:1'] });
    expect(S.lastAwards[0]).toMatchObject({ xp: 100, gold: 20 });
  });

  it('an online end in a non-online session changes and writes nothing', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0);
    const before = structuredClone(S.stats[mine.id]);
    const save = vi.spyOn(repo, 'saveStats');
    S.mode = 'bot';
    expect(await settlement.end(endOf(outcome({ id: '77:3' })))).toBe('not-counted');
    expect(await settlement.end({ kind: 'forfeit', winner: 0 })).toBe('not-counted');
    expect(save).not.toHaveBeenCalled();
    expect(S.stats[mine.id]).toEqual(before);
    S.mode = 'bot';
  });
});

describe('departure streak protection', () => {
  function playing() {
    const f = fixture();
    f.S.stats[f.mine.id].rewardStreak = 7;
    f.S.online.phase = 'playing';
    return f;
  }

  it('persists a streak reset after the first point so a tab close cannot keep the old streak', async () => {
    const { S, repo, mine, settlement } = playing();
    await repo.saveStats(mine.id, S.stats[mine.id]);
    await settlement.observe();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 7 });
    S.match.score = [0, 1];
    await settlement.observe();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0, games: 0 });
  });

  it.each(['desync', 'disconnected'] as const)('restores the original streak for an uncounted %s after reconnect', async reason => {
    const { S, repo, mine, settlement } = playing();
    S.match.score = [0, 1];
    await settlement.observe();
    S.online.phase = 'reconnecting';
    await settlement.observe();
    S.online.phase = 'playing';
    await settlement.observe();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0, games: 0 });
    S.online.phase = 'ended'; S.online.endReason = reason;
    await settlement.observe();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 7, games: 0, wins: 0, losses: 0, xp: 0 });
  });

  it('uses the prior streak on a real result and leaves no hold that can restore over the result', async () => {
    const { S, repo, mine, settlement } = playing();
    S.match.score = [1, 0];
    await settlement.observe();
    const outcome = { kind: 'departure' as const, id: 'match:departure', winner: 0 as const, evidence: { sets: [0, 0] as [number, number], score: [1, 0] as [number, number], setScores: [] } };
    await settlement.end(endOf(outcome));
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 8, games: 1, wins: 1 });
    S.online.phase = 'ended'; S.online.endReason = 'desync';
    await settlement.observe();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 8, games: 1, wins: 1 });
  });

  it('records the local leaver loss with the reward for its point (#2411), and a fresh page reads the reset', async () => {
    const { S, repo, mine, settlement } = playing();
    S.match.score = [1, 0];
    await settlement.observe();
    await settlement.end(endOf({ kind: 'departure', id: 'match:departure', winner: 1, evidence: { sets: [0, 0], score: [1, 0], setScores: [] } }));
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0, games: 1, losses: 1, xp: 6, gold: 1, afkReceipts: ['match:departure'] });
    const reboot = playing();
    reboot.S.stats[mine.id] = await repo.loadStats(mine.id);
    await reboot.settlement.observe();
    expect(reboot.S.stats[mine.id].rewardStreak).toBe(0);
  });
});

// #1993: the client's end card and the server ledger settle an AFK or departure end with one rule. Every row is settled on
// both sides of the seam with the same facts; the time-limit row is the case where a set ends on time at 3-2 and the next set
// stands at 3-2 in play: the evidence equals a set break, so both read it as one (maintainer decision on #1993).
describe('client and server settle AFK and departure ends alike', () => {
  type Pair = [number, number];
  const timed = { mode: 'online' as const, turbo: false, setsMode: 3 as const, custom: { ...CUSTOM_DEFAULT, on: true, time: 60 } };
  const rows: { name: string; phase: Phase; sets: Pair; setScores: Pair[]; score: Pair; timeLimit?: boolean }[] = [
    { name: 'first set in play', phase: 'play', sets: [0, 0], setScores: [], score: [8, 3] },
    { name: 'second set in play', phase: 'play', sets: [1, 0], setScores: [[15, 8]], score: [4, 2] },
    { name: 'between points', phase: 'point', sets: [0, 1], setScores: [[9, 15]], score: [6, 6] },
    { name: 'set break', phase: 'setend', sets: [1, 0], setScores: [[15, 8]], score: [15, 8] },
    { name: 'final checksum wait', phase: 'over', sets: [2, 0], setScores: [[15, 8], [15, 10]], score: [15, 10] },
    { name: 'time-limit set break', phase: 'setend', sets: [1, 0], setScores: [[3, 2]], score: [3, 2], timeLimit: true },
    { name: 'time-limit next set level with the last', phase: 'play', sets: [1, 0], setScores: [[3, 2]], score: [3, 2], timeLimit: true },
  ];
  for (const r of rows) for (const kind of ['scored', 'departure'] as const) {
    it.each([[0, 0], [0, 1], [1, 0], [1, 1]] as const)(`${kind} at ${r.name}: side %i, winner %i`, async (side, winner) => {
      const { S, mine, settlement } = fixture();
      if (r.timeLimit) S.online.rules = timed;
      S.online.side = side; S.match.phase = r.phase;
      S.match.sets = [...r.sets]; S.match.setScores = r.setScores.map(p => [...p] as Pair); S.match.score = [...r.score];
      const evidence = { sets: r.sets, score: r.score, setScores: r.setScores };
      const outcome = kind === 'scored'
        ? { kind, id: '77:parity', winner, basis: 'points' as const, evidence }
        : { kind, id: '77:parity', winner, evidence };
      expect(await settlement.end(endOf(outcome))).toBe('settled');
      const facts = { winner, ...evidence, smashes: S.match.stats.smashes, playSeconds: S.match.playSeconds, ending: kind === 'scored' ? 'afk' as const : 'departure' as const };
      const server = settleVerified(newProfileStats(), facts, S.online.rules!, side, { hour: 12, name: mine.name, inventory: [...mine.inventory], weekendFactor: S.weekendFactor });
      expect(S.lastAwards[side]).toEqual(server!.view);
    });
  }
});

// #2672 (maintainer decision of 2026-12-20): before the first point the staying seat gets 10 gold and 80 XP, the leaving seat nothing.
// Only Ranked counts a 0:0 departure; in an unranked match it is no result and pays neither seat. The server's half: ledger-contract "2672".
describe('a departure before the first point (#2672)', () => {
  function scoreless(side: Side) {
    const ctx = fixture(), { S } = ctx;
    S.online.side = side; S.online.phase = 'playing'; S.match.phase = 'play'; S.match.stats.smashes = [0, 0];
    return ctx;
  }
  const evidence = { sets: [0, 0] as [number, number], score: [0, 0] as [number, number], setScores: [] };

  it.each([[0, 0], [0, 1], [1, 0], [1, 1]] as const)('ranked: side %i, winner %i is paid on the device as the server books it', async (side, winner) => {
    const { S, repo, mine, settlement } = scoreless(side);
    S.online.conn.policy = RANKED;
    expect(await settlement.end(endOf({ kind: 'departure', id: '78:departure', winner, evidence }))).toBe('settled');
    const server = settleVerified(newProfileStats(), { winner, ...evidence, smashes: [0, 0], playSeconds: 61, ending: 'departure' }, S.online.rules!, side, { hour: 12, name: mine.name, inventory: [...mine.inventory], weekendFactor: S.weekendFactor })!;
    const paid = side === winner ? { gold: 10, xp: 80 } : { gold: 0, xp: 0 };
    expect(S.lastAwards[side]).toMatchObject(paid);
    expect(server.award).toMatchObject(paid);
    expect(S.lastAwards[side]).toEqual(server.view);
    expect(await repo.loadStats(mine.id)).toMatchObject({ xp: paid.xp, games: 1 });
  });

  it.each([['ranked', RANKED, 'settled'], ['unranked', UNRATED, 'not-counted']] as const)('%s: the device that leaves settles only a counted departure', async (_, policy, outcome) => {
    const { S, mine, settlement } = scoreless(0);
    S.online.conn.policy = policy;
    S.online.runner = { verifiedThrough: 600 } as unknown as NonNullable<typeof S.online.runner>;
    expect(await settlement.leaving()).toBe(outcome);
    expect(S.stats[mine.id]).toMatchObject({ gold: 0, xp: 0, games: outcome === 'settled' ? 1 : 0 });
  });
});

describe('AC-1 every match end writes the stats document exactly once', () => {
  const afk: ScoredAfk = { kind: 'scored', id: '91:1', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } };
  const departure: ScoredDeparture = { kind: 'departure', id: '91:departure', winner: 0, evidence: { sets: [0, 0], score: [5, 2], setScores: [] } };
  const ends: Record<string, MatchEnd> = {
    played: { kind: 'played', winner: 0, stats: { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] } },
    forfeit: { kind: 'forfeit', winner: 0 },
    afk: { kind: 'afk', outcome: afk },
    departure: { kind: 'departure', outcome: departure },
  };
  function liveOnline() {
    const ctx = fixture();
    ctx.S.match.score = [5, 2];
    return ctx;
  }

  for (const [name, e] of Object.entries(ends)) {
    it(`${name}: a second delivery writes and credits nothing more`, async () => {
      const { S, repo, mine, settlement, afterPlayed } = liveOnline();
      const save = vi.spyOn(repo, 'saveStats');
      expect(await settlement.end(e)).toBe('settled');
      const once = structuredClone(S.stats[mine.id]);
      expect(once.games).toBe(1);
      expect(await settlement.end(e)).toBe('duplicate');
      expect(save).toHaveBeenCalledTimes(1);
      expect(S.stats[mine.id]).toEqual(once);
      expect(await repo.loadStats(mine.id)).toEqual(once);
      expect(afterPlayed).toHaveBeenCalledTimes(name === 'played' ? 1 : 0);
    });

    it(`${name}: a different end kind of the same match is a duplicate`, async () => {
      const { S, mine, settlement } = liveOnline();
      await settlement.end(e);
      const once = structuredClone(S.stats[mine.id]);
      for (const other of Object.values(ends)) if (other !== e) expect(await settlement.end(other)).toBe('duplicate');
      expect(S.stats[mine.id]).toEqual(once);
    });
  }

  it('a new match identity settles again', async () => {
    const { S, mine, settlement } = liveOnline();
    await settlement.end(ends.played!);
    S.matchIdentity++;
    expect(await settlement.end(ends.forfeit!)).toBe('settled');
    expect(S.stats[mine.id]!.games).toBe(2);
  });

  it('a played end shows at once; its failed write is retried without paying twice', async () => {
    const { S, repo, mine, settlement, announceUnlocks } = liveOnline();
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' });
    expect(await settlement.end(ends.played!)).toBe('retrying');
    expect(S.lastAwards[0]).not.toBeNull();
    expect(announceUnlocks).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]![1]).toBe(save.mock.calls[0]![1]);
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, wins: 1 });
    expect(announceUnlocks).toHaveBeenCalledTimes(1);
  });

  describe('local quit', () => {
    function quitting() {
      const ctx = liveOnline();
      ctx.S.online.phase = 'playing'; ctx.S.online.seed = 91;
      return ctx;
    }
    it('records the loss under the departure receipt before the leave clears the match', async () => {
      const { S, repo, mine, settlement } = quitting();
      expect(await settlement.leaving()).toBe('settled');
      expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, wins: 0, afkReceipts: ['91:departure'] });
      expect(S.lastAwards[0]).not.toBeNull();
    });
    it('a quit after the result is a duplicate', async () => {
      const { S, mine, settlement } = quitting();
      await settlement.end(ends.played!);
      const once = structuredClone(S.stats[mine.id]);
      expect(await settlement.leaving()).toBe('duplicate');
      expect(S.stats[mine.id]).toEqual(once);
    });
    it('a quit after the deciding tick books no departure: the played end that follows is the result (#2707)', async () => {
      const { S, repo, mine, settlement } = quitting();
      S.match.phase = 'over'; S.online.settleAt = 29; S.online.held = [{ kind: 'gameOver', winner: 0 }];
      expect(await settlement.leaving()).toBe('not-counted');
      expect(await settlement.end(ends.played!)).toBe('settled');
      expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, wins: 1 });
    });
    it('a quit before any point counts nothing', async () => {
      const { S, repo, settlement } = quitting();
      S.match.score = [0, 0];
      const save = vi.spyOn(repo, 'saveStats');
      expect(await settlement.leaving()).toBe('not-counted');
      expect(save).not.toHaveBeenCalled();
    });
  });
});

describe('#2694 an early online end gives the quests what the server counts', () => {
  const evidence = { sets: [1, 0] as [number, number], score: [6, 9] as [number, number], setScores: [[15, 11]] as [number, number][] };
  it('credits a departure once, for the winner and the leaver alike', async () => {
    for (const winner of [0, 1] as const) {
      const { settlement, afterDeparture, S } = fixture();
      const outcome = { kind: 'departure' as const, id: `${winner}:departure`, winner, evidence };
      expect(await settlement.end(endOf(outcome))).toBe('settled');
      expect(afterDeparture).toHaveBeenCalledTimes(1);
      expect(afterDeparture).toHaveBeenCalledWith(outcome, S.match.stats);
      expect(await settlement.end(endOf(outcome))).toBe('duplicate');
      expect(afterDeparture).toHaveBeenCalledTimes(1);
    }
  });
  it('gives an AFK end no quest credit', async () => {
    const { settlement, afterDeparture } = fixture();
    const afk: ScoredAfk = { kind: 'scored', id: '5:afk', winner: 0, basis: 'points', evidence };
    await settlement.end(endOf(afk));
    expect(afterDeparture).not.toHaveBeenCalled();
  });
});

describe('retry bounds of an unlimited retry', () => {
  const afk = (id: string): MatchEnd => ({ kind: 'afk', outcome: { kind: 'scored', id, winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } } });

  it('a late write keeps the end cards of the newer match and still shows the toasts', async () => {
    const { S, repo, settlement, announceUnlocks } = fixture();
    vi.spyOn(repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' });
    expect(await settlement.end(afk('a:1'))).toBe('retrying');
    S.matchIdentity++;   // match B starts
    const cardsOfB = [null, null] as typeof S.lastAwards;
    S.lastAwards = cardsOfB;
    await vi.advanceTimersByTimeAsync(2000);   // A's write lands
    expect(S.lastAwards).toBe(cardsOfB);
    expect(announceUnlocks).toHaveBeenCalledTimes(1);
  });

  it('reports a failed save once per match end, not once per retry', async () => {
    const { repo, settlement, reportSave } = fixture();
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValue({ ok: false, reason: 'local' });
    await settlement.end(afk('a:1'));
    await vi.advanceTimersByTimeAsync(2000 + 4000 + 8000);   // three failed retries
    expect(save).toHaveBeenCalledTimes(4);
    expect(reportSave).toHaveBeenCalledTimes(1);
  });

  it('writes a document once per retry tick for every end that waits on it', async () => {
    const { S, repo, settlement, announceUnlocks } = fixture();
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' }).mockResolvedValueOnce({ ok: false, reason: 'local' });
    await settlement.end(afk('a:1'));
    S.matchIdentity++;
    await settlement.end(afk('b:1'));
    expect(save).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);   // one retry tick
    expect(save).toHaveBeenCalledTimes(3);
    expect(announceUnlocks).toHaveBeenCalledTimes(2);
  });
});

describe('#2511 the retry stops after about 10 minutes and tells the player once', () => {
  const afk = (id: string): MatchEnd => ({ kind: 'afk', outcome: { kind: 'scored', id, winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } } });
  const TEN_MINUTES = 10 * 60_000;

  it('AC-1 stops retrying one pending result 10 minutes after its first try', async () => {
    const { repo, settlement } = fixture();
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValue({ ok: false, reason: 'local' });
    await settlement.end(afk('a:1'));
    await vi.advanceTimersByTimeAsync(TEN_MINUTES - 1);
    const tries = save.mock.calls.length;
    expect(tries).toBeGreaterThan(10);   // it kept trying until the limit
    await vi.advanceTimersByTimeAsync(60 * 60_000);   // one more hour
    expect(save).toHaveBeenCalledTimes(tries);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('AC-2 tells the player once at the stop when the result belongs to the current match', async () => {
    const { S, repo, settlement, announceUnsaved } = fixture();
    vi.spyOn(repo, 'saveStats').mockResolvedValue({ ok: false, reason: 'local' });
    S.match.phase = 'over';
    await settlement.end(afk('a:1'));
    await vi.advanceTimersByTimeAsync(TEN_MINUTES - 1);
    expect(announceUnsaved).not.toHaveBeenCalled();   // AC-3: silent before the stop
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(announceUnsaved).toHaveBeenCalledTimes(1);
  });

  it('AC-2 never covers a newer match: the message waits for the menu', async () => {
    const { S, repo, settlement, announceUnsaved } = fixture();
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValue({ ok: false, reason: 'local' });
    await settlement.end(afk('a:1'));
    S.matchIdentity++; S.match.phase = 'play';   // match B runs when A's retry stops
    await vi.advanceTimersByTimeAsync(TEN_MINUTES + 60_000);
    const tries = save.mock.calls.length;
    expect(announceUnsaved).not.toHaveBeenCalled();
    S.match.phase = 'menu';   // the player leaves B
    await vi.advanceTimersByTimeAsync(5000);
    expect(announceUnsaved).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(announceUnsaved).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(tries);   // waiting for the menu writes nothing
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a result that lands before the stop says nothing', async () => {
    const { repo, settlement, announceUnsaved } = fixture();
    vi.spyOn(repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' }).mockResolvedValueOnce({ ok: false, reason: 'local' });
    await settlement.end(afk('a:1'));
    await vi.advanceTimersByTimeAsync(TEN_MINUTES * 2);
    expect(announceUnsaved).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the limit counts from each result\'s own first try', async () => {
    const { S, repo, settlement, announceUnsaved } = fixture();
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValue({ ok: false, reason: 'local' });
    S.match.phase = 'menu';
    await settlement.end(afk('a:1'));
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    S.matchIdentity++;
    S.stats.other = newProfileStats(); S.profile = { ...S.profile!, id: 'other' }; S.profiles = [S.profile];
    await settlement.end(afk('b:1'));
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 30_000);   // A stopped, B still retries
    expect(announceUnsaved).toHaveBeenCalledTimes(1);
    const tries = save.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(save.mock.calls.length).toBeGreaterThan(tries);
    expect(save.mock.calls.slice(tries).every(([id]) => id === 'other')).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(announceUnsaved).toHaveBeenCalledTimes(2);
  });
});

describe('#2443 an unpaid bot match gives no quest credit and counts no stats', () => {
  const stats = { longest: 4, rally: 4, smashes: [2, 1] as [number, number], faults: [0, 1] as [number, number], touches: [9, 7] as [number, number] };
  function bot() {
    const f = fixture();
    f.S.mode = 'bot'; f.S.match.score = [15, 10]; f.S.match.sets = [1, 0];
    return f;
  }

  it('3065 a trial of numbers nobody saved settles nothing: no gold, no XP, no quest, no statistics', async () => {
    const { S, mine, settlement, afterPlayed } = bot();
    selectTrial(S, { typed: { ...MOVES_STANDARD, spikePower: 1.2 }, now: MOVES_STANDARD, plays: 'typed' });
    const before = structuredClone(S.stats[mine.id]);
    expect(await settlement.end({ kind: 'played', winner: 0, stats })).toBe('not-counted');
    expect(await settlement.end({ kind: 'giveup', giver: 0, stats } as MatchEnd)).toBe('not-counted');
    expect(afterPlayed).not.toHaveBeenCalled();
    expect(S.stats[mine.id]).toEqual(before);
    selectPlaytest(S, 1);   // an ordinary playtest pays as before
    expect(await settlement.end({ kind: 'played', winner: 0, stats })).toBe('settled');
  });

  it('an unpaid played end credits no quest and leaves the stats as they were', async () => {
    const { S, mine, settlement, afterPlayed } = bot();
    const before = structuredClone(S.stats[mine.id]);
    expect(await settlement.end({ kind: 'played', winner: 0, stats, unpaid: true })).toBe('settled');
    expect(afterPlayed).not.toHaveBeenCalled();
    expect(S.stats[mine.id]).toEqual(before);
  });

  it('a paid played end still credits the quest and counts the game', async () => {
    const { S, mine, settlement, afterPlayed } = bot();
    expect(await settlement.end({ kind: 'played', winner: 0, stats })).toBe('settled');
    expect(afterPlayed).toHaveBeenCalledTimes(1);
    expect(S.stats[mine.id]).toMatchObject({ games: 1, wins: 1 });
  });
});

describe('a tournament match with a guest (#2892)', () => {
  it.each([[BRACKET, true], [BRACKET_UNPAID, false]] as const)('pays only when both players have an account', async (policy, pays) => {
    const f = fixture();
    f.S.online.conn.policy = policy; f.S.match.score = [15, 3]; f.S.match.phase = 'over';
    expect(await f.settlement.end({ kind: 'played', winner: 0, stats: f.S.match.stats })).toBe('settled');
    expect(f.S.lastAwards[0] !== null).toBe(pays);
    expect((f.S.stats[f.mine.id]!.gold ?? 0) > 0).toBe(pays);
    expect(f.afterPlayed.mock.calls.length > 0).toBe(pays);
  });
  it.each([['a win', 0], ['a loss', 1]] as const)('leaves the saved win streak alone after %s without pay', async (_, winner) => {
    const f = fixture();
    f.S.stats[f.mine.id]!.rewardStreak = 7; await f.repo.saveStats(f.mine.id, f.S.stats[f.mine.id]!);
    f.S.online.conn.policy = BRACKET_UNPAID; f.S.online.phase = 'playing'; f.S.match.score = [1, 0];
    await f.settlement.observe();
    expect((await f.repo.loadStats(f.mine.id))!.rewardStreak).toBe(7);
    f.S.match.phase = 'over';
    await f.settlement.end({ kind: 'played', winner, stats: f.S.match.stats });
    expect((await f.repo.loadStats(f.mine.id))!.rewardStreak).toBe(7);
    expect(f.S.stats[f.mine.id]!.rewardStreak).toBe(7);
  });
});
