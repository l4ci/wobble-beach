import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { ScoredAfk } from '../../../src/game/online-terminal';
import { levelFor, levelRewards } from '../../../src/profile/economy';
import { createAfkSettlement } from '../../../src/app/afk-settlement';
import { createSettlement } from '../../../src/app/settlement';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { normProfile } from '../../../src/storage/profile-codec';
import { newProfileStats } from '../../../src/profile/model';
import type { OnlineEndReason, OnlineView } from '../../../src/config/online-view';
import { endModel } from '../../../src/ui/screens/online-end';
import { countedOnlineResult } from '../../../src/config/online-result';
import { settleVerified } from '../../../src/profile/canonical-match';
import type { Phase } from '../../../src/sim/types';
import type { ServerEconomy } from '../../../src/app/economy-port';
import { economyPortOf } from './support/economy-port';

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
  const settlement = createAfkSettlement({
    session: S, repo, reportSave, settlement: booking,
    schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
  });
  return { S, repo, mine, settlement, announceUnlocks, refreshProfileButton, saveProfile, hour, reportSave };
}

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
  disconnected: [{ winner: 1, end: { departureEnd: { winner: 1, sets: [0, 0], score: [3, 7] } } }, { winner: null }],
  scoreless: [{ winner: null }], simultaneous: [{ winner: null }], desync: [{ winner: null }], abandoned: [{ winner: null }],
} satisfies Record<OnlineEndReason, { winner: 0 | 1 | null; court?: 0 | 1 | null; end?: Partial<OnlineView> }[]>;

describe('one counted result for the end board and streak tracking', () => {
  for (const [reason, cases] of Object.entries(endCases)) for (const [index, entry] of cases.entries()) {
    const c: { winner: 0 | 1 | null; court?: 0 | 1 | null; end?: Partial<OnlineView> } = entry;
    it.each([0, 1] as const)(`${reason} outcome ${index}, local side %i`, async side => {
      const { S, repo, mine, settlement, reportSave } = fixture();
      S.online.side = side; S.online.phase = 'playing';
      S.stats[mine.id].rewardStreak = 7; S.match.score = [0, 1];
      await settlement.track();
      expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0 });
      const court = c.court === undefined ? 0 : c.court;
      S.match.phase = court === null ? 'play' : 'over'; S.match.sets = court === 1 ? [0, 1] : [1, 0];
      Object.assign(S.online, { phase: 'ended', endReason: reason, ...c.end });
      expect(countedOnlineResult(S.online, court)).toMatchObject({ reason, winner: c.winner });
      const board = endModel('online', S.online, undefined, false, court);
      expect(board.result).toBe(c.winner === null ? 'void' : c.winner === side ? 'win' : 'loss');
      expect(board.played).toBe(reason === 'over' && c.winner !== null);
      reportSave.mockClear();
      expect(await settlement.track()).toBe(c.winner === null);
      expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: c.winner === null ? 7 : 0 });
      expect(reportSave).toHaveBeenCalledTimes(c.winner === null ? 1 : 0);
      expect(await settlement.track()).toBe(false); // restoring consumes the hold
      expect(reportSave).toHaveBeenCalledTimes(c.winner === null ? 1 : 0);
    });
  }

  it('only restores an ended online match with a hold for the same identity', async () => {
    const { S, repo, mine, settlement } = fixture();
    S.online.phase = 'playing'; S.stats[mine.id].rewardStreak = 7; S.match.score = [0, 1];
    await settlement.track();
    S.online.endReason = 'desync';
    expect(await settlement.track()).toBe(false); // still playing
    S.online.phase = 'ended'; S.mode = 'bot';
    expect(await settlement.track()).toBe(false);
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0 });
    S.mode = 'online'; S.matchIdentity++;
    expect(await settlement.track()).toBe(false);
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0 });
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
    await ordinary.settlement.record(outcome);
    await weekend.settlement.record(outcome);
    const base = ordinary.S.lastAwards[0]!;
    expect(weekend.S.lastAwards[0]).toMatchObject({ xp: base.xp * 2, gold: base.gold * 2, weekendExtraXp: base.xp, weekendExtraGold: base.gold });
    expect(await weekend.settlement.record(outcome)).toBe(false);
  });

  it('1997 a live profile keeps the server gold, XP and items; games and wins still count', async () => {
    const live: ServerEconomy = { mode: () => 'live', view: () => null, command: async () => ({ kind: 'failed' }), visit: async () => undefined, quests: () => undefined, signedIn: () => true };
    const { S, mine, settlement } = fixture(live);
    Object.assign(S.stats[mine.id], { gold: 100, xp: 40 });
    const inventory = [...mine.inventory];
    expect(await settlement.record({ kind: 'scored', id: '77:live', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } })).toBe(true);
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
    const recorded = settlement.record({ kind: 'scored', id: '77:1', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } });
    expect(S.lastAwards).toEqual([null, null]);
    expect(announceUnlocks).not.toHaveBeenCalled();
    expect(refreshProfileButton).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(await recorded).toBe(true);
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
    expect(await settlement.record(outcome)).toBe(true);
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, wins: 1, rewardStreak: 3, xp: 112, gold: 54, afkReceipts: ['77:departure'] });
    expect(S.lastAwards[0]).toMatchObject({ xp: 112, gold: 14, goldPoints: 1, goldSets: 0, goldGame: 10 });
    expect(await settlement.record(outcome)).toBe(false);
    const reboot = fixture();
    reboot.S.stats[reboot.mine.id] = await repo.loadStats(mine.id);
    expect(await reboot.settlement.record(outcome)).toBe(false);
    expect(reboot.S.stats[reboot.mine.id]).toMatchObject({ games: 1, xp: 112, rewardStreak: 3 });
  });

  it('does not count a finished set twice when the opponent leaves during its break', async () => {
    const { S, repo, mine, settlement } = fixture();
    S.match.phase = 'setend';
    S.match.score = [15, 8]; S.match.sets = [1, 0]; S.match.setScores = [[15, 8]];
    await settlement.record({ kind: 'departure', id: '77:departure', winner: 0, evidence: { sets: [1, 0], score: [15, 8], setScores: [[15, 8]] } });
    expect(await repo.loadStats(mine.id)).toMatchObject({ points: 15, pointsAgainst: 8, xp: 114, gold: 70 });
    expect(S.lastAwards[0]).toMatchObject({ goldPoints: 15, goldSets: 5, goldGame: 10 });
  });

  it('keeps claims and pending retries isolated between instances', async () => {
    const a = fixture(), b = fixture();
    vi.spyOn(a.repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' });
    const outcome: ScoredAfk = { kind: 'scored', id: '77:1', winner: 0, basis: 'points', evidence: { sets: [0, 0], score: [8, 3], setScores: [] } };
    expect(await a.settlement.record(outcome)).toBe(false);
    expect(b.settlement.isSettled()).toBe(false);
    expect(await b.settlement.record(outcome)).toBe(true);
    expect(a.S.lastAwards).toEqual([null, null]);
    await vi.advanceTimersByTimeAsync(2000);
    for (const ctx of [a, b]) {
      expect(await ctx.repo.loadStats(ctx.mine.id)).toMatchObject({ games: 1, xp: 100, afkReceipts: ['77:1'] });
      expect(ctx.announceUnlocks).toHaveBeenCalledTimes(1);
      expect(ctx.settlement.claim()).toBe(false);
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
    await settlement.record(outcome());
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
    await settlement.record(outcome({ evidence: { sets: [0, 0], score: [4, 1], setScores: [] } }));
    // 4 points * 2 + 2 smashes * 2 + (40 + 40) * 5/15 = 38.67
    expect(S.lastAwards[0]).toMatchObject({ xp: 39 });
    expect(S.lastAwards[0]!.streakCount).toBeUndefined();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 3 });
  });

  it('an AFK win advances the win streaks like a normal online win; the AFK loss resets them like a normal loss', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0);
    Object.assign(S.stats[mine.id], { streak: 2, bestStreak: 5, rewardStreak: 3 });
    await settlement.record(outcome());
    expect(await repo.loadStats(mine.id)).toMatchObject({ streak: 3, bestStreak: 5, rewardStreak: 4 });
    const idle = online(1);
    Object.assign(S.stats[idle.id], { streak: 4, bestStreak: 6, rewardStreak: 2 });
    S.matchIdentity++;
    await settlement.record(outcome({ id: '77:9', winner: 0 }));
    expect(await repo.loadStats(idle.id)).toMatchObject({ streak: 0, bestStreak: 6, rewardStreak: 0 });
  });

  it('508 an AFK win pays the streak award on top of the base (20-gold floor inside the base) and shows it in the view', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0);
    S.stats[mine.id].rewardStreak = 3;   // this win is the 4th: 1.4x
    await settlement.record(outcome());
    expect(await repo.loadStats(mine.id)).toMatchObject({ xp: 140, gold: 28 + lg(140), rewardStreak: 4 });
    expect(S.lastAwards[0]).toMatchObject({ xp: 140, gold: 28, xpBefore: 0, xpAfter: 140, streakCount: 4, streakTenths: 14, streakExtraXp: 40, streakExtraGold: 8 });
  });

  it('508 an AFK loss pays no streak award and resets the reward streak; an unscored end changes nothing', async () => {
    const { S, settlement } = ctx;
    const mine = online(1);
    S.stats[mine.id].rewardStreak = 5;
    await settlement.record(outcome({ winner: 0, evidence: { sets: [1, 0], score: [3, 8], setScores: [[15, 9]] } }));
    expect(S.stats[mine.id]).toMatchObject({ xp: 76, gold: 9, rewardStreak: 0 });
    expect(S.lastAwards[1]!.streakCount).toBeUndefined();
    await settlement.record({ kind: 'unscored', id: '77:2', reason: 'untouched', evidence: { sets: [0, 0], score: [0, 0], setScores: [] } } as unknown as Afk);
    expect(S.stats[mine.id]).toMatchObject({ xp: 76, gold: 9, rewardStreak: 0 });
  });

  it('the idle side keeps completed-set gold only and still records the loss', async () => {
    const { S, settlement } = ctx;
    const mine = online(1);
    await settlement.record(outcome({ winner: 0, evidence: { sets: [1, 0], score: [3, 8], setScores: [[15, 9]] } }));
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
    await settlement.record(outcome());
    await settlement.record(outcome());
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toBe(mine.id);
    // Reload: a fresh service instance receives the stored document with its receipt.
    const reloaded = fixture();
    reloaded.S.profile = mine;
    reloaded.S.stats[mine.id] = await repo.loadStats(mine.id);
    const reloadedSave = vi.spyOn(reloaded.repo, 'saveStats');
    expect(await reloaded.settlement.record(outcome())).toBe(false);
    expect(reloadedSave).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(1);
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, xp: 100, gold: 20 + lg(100) });
    expect(S.stats[other.id]).toEqual(otherBefore);
  });

  it('a failed write is retried with the same candidate, never applied twice, and announced only once saved', async () => {
    const { S, repo, settlement, announceUnlocks, refreshProfileButton, reportSave } = ctx;
    const mine = online(0);
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' });
    await settlement.record(outcome());
    expect(S.lastAwards).toEqual([null, null]);
    expect(announceUnlocks).not.toHaveBeenCalled();
    expect(refreshProfileButton).not.toHaveBeenCalled();
    expect((await repo.loadStats(mine.id)).afkReceipts).toBeUndefined();
    S.matchIdentity++;
    await settlement.record(outcome());   // a redelivery must not apply it again either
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
    expect(reportSave).toHaveBeenCalledTimes(2);
  });

  it('stops after five retries while retaining the credited document and receipt in memory', async () => {
    const { S, repo, settlement, announceUnlocks } = ctx;
    const mine = online(0);
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValue({ ok: false, reason: 'local' });
    expect(await settlement.record(outcome())).toBe(false);
    await vi.advanceTimersByTimeAsync(10000);
    expect(save).toHaveBeenCalledTimes(6);
    await vi.advanceTimersByTimeAsync(60000);
    expect(save).toHaveBeenCalledTimes(6);
    expect(S.stats[mine.id]).toMatchObject({ games: 1, xp: 100, afkReceipts: ['77:1'] });
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 0, xp: 0 });
    expect(S.lastAwards).toEqual([null, null]);
    expect(announceUnlocks).not.toHaveBeenCalled();
  });

  it('stops retrying when the credited profile document was removed', async () => {
    const { S, repo, settlement, announceUnlocks } = ctx;
    const mine = online(0);
    const save = vi.spyOn(repo, 'saveStats').mockResolvedValueOnce({ ok: false, reason: 'local' });
    await settlement.record(outcome());
    delete S.stats[mine.id];
    await vi.advanceTimersByTimeAsync(10000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(announceUnlocks).not.toHaveBeenCalled();
  });

  it('Custom rules pay the same XP and gold as Standard', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0, true);
    await settlement.record(outcome());
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 1, wins: 1, points: 8, xp: 100, gold: 20 + lg(100), afkReceipts: ['77:1'] });
    expect(S.lastAwards[0]).toMatchObject({ xp: 100, gold: 20 });
  });

  it('an unscored outcome or a non-online session changes and writes nothing', async () => {
    const { S, repo, settlement } = ctx;
    const mine = online(0);
    const before = structuredClone(S.stats[mine.id]);
    const save = vi.spyOn(repo, 'saveStats');
    await settlement.record({ kind: 'unscored', id: '77:2', reason: 'untouched', evidence: { sets: [0, 0], score: [0, 0], setScores: [] } } as unknown as Afk);
    S.mode = 'bot';
    await settlement.record(outcome({ id: '77:3' }));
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
    await settlement.track();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 7 });
    S.match.score = [0, 1];
    await settlement.track();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0, games: 0 });
  });

  it.each(['desync', 'disconnected'] as const)('restores the original streak for an uncounted %s after reconnect', async reason => {
    const { S, repo, mine, settlement } = playing();
    S.match.score = [0, 1];
    await settlement.track();
    S.online.phase = 'reconnecting';
    await settlement.track();
    S.online.phase = 'playing';
    await settlement.track();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0, games: 0 });
    S.online.phase = 'ended'; S.online.endReason = reason;
    await settlement.track();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 7, games: 0, wins: 0, losses: 0, xp: 0 });
  });

  it('uses the prior streak on a real result and leaves no hold that can restore over the result', async () => {
    const { S, repo, mine, settlement } = playing();
    S.match.score = [1, 0];
    await settlement.track();
    const outcome = { kind: 'departure' as const, id: 'match:departure', winner: 0 as const, evidence: { sets: [0, 0] as [number, number], score: [1, 0] as [number, number], setScores: [] } };
    await settlement.record(outcome);
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 8, games: 1, wins: 1 });
    S.online.phase = 'ended'; S.online.endReason = 'desync';
    await settlement.track();
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 8, games: 1, wins: 1 });
  });

  it('records the local leaver loss without rewards, and a fresh page reads the reset', async () => {
    const { S, repo, mine, settlement } = playing();
    S.match.score = [1, 0];
    await settlement.track();
    await settlement.record({ kind: 'departure', id: 'match:departure', winner: 1, evidence: { sets: [0, 0], score: [1, 0], setScores: [] } });
    expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0, games: 1, losses: 1, xp: 0, gold: 0, afkReceipts: ['match:departure'] });
    const reboot = playing();
    reboot.S.stats[mine.id] = await repo.loadStats(mine.id);
    await reboot.settlement.track();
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
      expect(await settlement.record(outcome)).toBe(true);
      const facts = { winner, ...evidence, smashes: S.match.stats.smashes, playSeconds: S.match.playSeconds, ending: kind === 'scored' ? 'afk' as const : 'departure' as const };
      const server = settleVerified(newProfileStats(), facts, S.online.rules!, side, { hour: 12, name: mine.name, inventory: [...mine.inventory], weekendFactor: S.weekendFactor });
      expect(S.lastAwards[side]).toEqual(server!.view);
    });
  }
});
