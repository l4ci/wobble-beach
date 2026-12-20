import { describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { createSettlement, estimateFor, matchAwards, type SettleInput } from '../../../src/app/settlement';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { ruleInputs } from '../../../src/game/session';
import { gameAwards, levelFor } from '../../../src/profile/economy';
import { gameResultOf, matchResultOf } from '../../../src/profile/canonical-match';
import { newProfileStats } from '../../../src/profile/model';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { normProfile } from '../../../src/storage/profile-codec';
import type { MatchStats, Side } from '../../../src/sim/types';
import { economyPortOf } from './support/economy-port';

const STATS: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
/** The first XP of level 5: any paid result from one XP below reaches the level-5 milestone item. */
const LEVEL5 = (() => { let xp = 0; while (levelFor(xp) < 5) xp++; return xp; })();

function fixture(mode: 'bot' | 'online') {
  const S = createAppState({ createFxState, rng: seededRng(1) }).session;
  const repo = new MemoryRepository(() => 'profile');
  const mine = normProfile({ name: 'Ada', color: 'Blau', country: 'DE' }, () => 'mine')!;
  S.profile = mine; S.profiles = [mine];
  S.stats[mine.id] = { ...newProfileStats(), xp: LEVEL5 - 1, rewardLevel: 4 };
  S.mode = mode; S.level = 1; S.setsMode = 1;
  if (mode === 'online') S.online.rules = { mode: 'online', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: false } };
  S.match.score = [15, 9]; S.match.sets = [1, 0]; S.match.stats = STATS; S.match.playSeconds = 61;
  const saveProfile = vi.fn(), announceUnlocks = vi.fn(), refreshProfileButton = vi.fn(), reportSave = vi.fn();
  const economy = economyPortOf({ S, persistence: { saveProfile, saveStatsOf: vi.fn() } });
  const settlement = createSettlement({ session: S, repo, hour: () => 12, reportSave, saveProfile, announceUnlocks, refreshProfileButton, economy });
  return { S, repo, mine, settlement, saveProfile, announceUnlocks, refreshProfileButton };
}

const gameInput = (S: ReturnType<typeof fixture>['S'], side: Side = 0): SettleInput => {
  const finished = { winner: 0 as Side, state: S.match, stats: STATS }, played = { mode: S.mode, rules: ruleInputs(S), botLevel: 1 };
  return { kind: 'game', result: matchResultOf(finished, played), base: gameAwards(gameResultOf(finished, played), [true, true])[side]!, full: true };
};
const earlyEnd = (S: ReturnType<typeof fixture>['S'], kind: 'afk' | 'departure'): SettleInput => ({
  kind, winner: 0, end: { sets: [0, 0], score: [8, 3], setScores: [], smashes: [2, 1] }, rules: ruleInputs(S), stats: STATS, playSeconds: 61, receiptId: `77:${kind}`,
});

// AC-3 (#2108): one test per result kind, through the settlement module only.
describe('settlement: one write protocol per result kind', () => {
  for (const kind of ['game', 'afk', 'departure'] as const) {
    it(`${kind}: saves the stats, the milestone items and the end card; the queue estimate reads that card`, async () => {
      const { S, repo, mine, settlement, saveProfile, announceUnlocks, refreshProfileButton } = fixture(kind === 'game' ? 'bot' : 'online');
      const booked = settlement.settle([{ p: mine, side: 0, input: kind === 'game' ? gameInput(S) : earlyEnd(S, kind) }]);

      expect(await booked.saved).toBe(true);
      const stored = await repo.loadStats(mine.id);
      expect(stored.games).toBe(1);
      expect(stored.xp).toBeGreaterThan(LEVEL5 - 1);
      expect(stored.rewardLevel).toBe(5);
      expect(saveProfile).toHaveBeenCalledTimes(1);   // the milestone item is in the inventory
      expect(mine.inventory).toContain('headband:gold');
      expect(S.lastAwards).toEqual([null, null]);   // not shown before publish

      booked.publish();
      const card = S.lastAwards[0]!;
      expect(card.levelItems).toEqual(['headband:gold']);
      expect(S.lastAwards[1]).toBeNull();
      expect(card.gold).toBeGreaterThan(0);
      expect(estimateFor(matchAwards(S), 0)).toEqual({ gold: card.gold, xp: card.xp });
      expect(estimateFor(matchAwards(S), 1)).toEqual({ gold: 0, xp: 0 });
      expect(announceUnlocks).toHaveBeenCalledWith(mine.id, expect.any(Array));
      expect(refreshProfileButton).toHaveBeenCalledTimes(1);
    });
  }

  it('unpaid bot game #2440 #2443: counts no progress and clears reward cards without granting a level item', async () => {
    const { S, repo, mine, settlement, saveProfile, announceUnlocks } = fixture('bot');
    S.stats[mine.id].goldEarned = 9;
    const booked = settlement.settle([{ p: mine, side: 0, input: gameInput(S) }], true);
    expect(await booked.saved).toBe(true);
    expect(await repo.loadStats(mine.id)).toMatchObject({ games: 0, wins: 0, xp: LEVEL5 - 1, gold: 0, goldEarned: 9, rewardLevel: 4 });
    expect(S.stats[mine.id].firstWinGold).toBeUndefined();
    expect(S.stats[mine.id].rewardStreak).toBeUndefined();
    expect(mine.inventory).not.toContain('headband:gold');
    expect(saveProfile).not.toHaveBeenCalled();
    booked.publish();
    expect(S.lastAwards).toEqual([null, null]);
    expect(estimateFor(matchAwards(S), 0)).toEqual({ gold: 0, xp: 0 });
    expect(announceUnlocks).not.toHaveBeenCalledWith(mine.id, expect.arrayContaining([expect.objectContaining({ id: expect.any(String) })]));
  });

  it('forfeit: saves the counted game, pays no card and leaves the end cards and the estimate as they were', async () => {
    const { S, repo, mine, settlement, saveProfile, refreshProfileButton } = fixture('online');
    const before = S.lastAwards;
    const booked = settlement.settle([{ p: mine, side: 0, input: { kind: 'forfeit', winner: 0, full: true } }]);

    expect(await booked.saved).toBe(true);
    const stored = await repo.loadStats(mine.id);
    expect(stored).toMatchObject({ games: 1, wins: 1, xp: LEVEL5 - 1, rewardLevel: 4 });
    expect(saveProfile).not.toHaveBeenCalled();
    booked.publish();
    expect(S.lastAwards).toBe(before);
    expect(booked.views).toEqual([null, null]);
    expect(estimateFor(matchAwards(S), 0)).toEqual({ gold: 0, xp: 0 });
    expect(refreshProfileButton).toHaveBeenCalledTimes(1);
  });

  it('a game with two seats publishes one new end-card tuple for both sides', async () => {
    const { S, mine, settlement } = fixture('bot');
    const other = normProfile({ name: 'Bo', color: 'Rot', country: 'DE' }, () => 'other')!;
    S.profiles.push(other); S.stats[other.id] = newProfileStats(); S.mode = '2p';
    const booked = settlement.settle([{ p: mine, side: 0, input: gameInput(S, 0) }, { p: other, side: 1, input: gameInput(S, 1) }]);
    const before = S.lastAwards;
    booked.publish();
    expect(S.lastAwards).not.toBe(before);
    expect(S.lastAwards[0]).not.toBeNull(); expect(S.lastAwards[1]).not.toBeNull();
    expect(estimateFor(matchAwards(S), 1)).toEqual({ gold: S.lastAwards[1]!.gold, xp: S.lastAwards[1]!.xp });
  });
});
