import { describe, expect, it } from 'vitest';
import { CAREER, CAREER_OPPONENTS } from '../../../src/data/career';
import { careerRuleInputs } from '../../../src/profile/career';
import { settleGame, type Outcome } from '../../../src/profile/settle';
import { newProfileStats } from '../../../src/profile/model';
import { matchResultOf } from '../../../src/profile/canonical-match';
import { questEligible, questIncrement } from '../../../src/profile/quest-progress';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import type { Award } from '../../../src/profile/economy';
import type { MatchResult } from '../../../src/profile/stats';
import type { QuestInstance, QuestMatchCapture } from '../../../src/config/quests';
import type { MatchStats } from '../../../src/sim/types';
import { mergeStats } from '../../../src/storage/sync-core';

const ST: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
const BASE: Award = { gold: 100, xp: 100, goldPoints: 60, goldSets: 30, goldGame: 10 };
const result = (o: Partial<Omit<MatchResult, 'hour'>> = {}): Omit<MatchResult, 'hour'> =>
  ({ winner: 0, score: [15, 10], sets: [1, 0], stats: ST, maxDeficit: [0, 0], playSeconds: 60, level: 0, mode: 'bot', turbo: false, setsMode: 1, ...o });
const game = (o: Partial<Omit<MatchResult, 'hour'>> = {}): Outcome => ({ kind: 'game', name: 'Ann', side: 0, result: result(o), base: BASE, full: true });
const ctx = (career?: string, weekendFactor?: number) => ({ hour: 12, inventory: [] as string[], ...(career ? { career } : {}), ...(weekendFactor ? { weekendFactor } : {}) });
const [first, second] = CAREER_OPPONENTS;

describe('settleGame with a career opponent', () => {
  it('a win over the next opponent raises the step and pays its first-win gold once, as its own line', () => {
    const st = newProfileStats(), plain = newProfileStats();
    const { award, view } = settleGame(st, game(), ctx(first.id));
    settleGame(plain, game(), ctx());
    expect(st.careerStep).toBe(1);
    expect(view?.careerGold).toBe(first.firstWinGold);
    expect(view?.gold).toBe(award!.gold);   // the match line stays the match reward
    expect(st.gold).toBe(plain.gold + first.firstWinGold);
    expect(st.goldEarned).toBe(plain.goldEarned! + first.firstWinGold);
  });
  it('a signed-in account (careerGold false): the step rises, neither the stats nor the card claim the gold only the server books', () => {
    const st = newProfileStats(), plain = newProfileStats();
    const { view } = settleGame(st, game(), { ...ctx(first.id), careerGold: false });
    settleGame(plain, game(), ctx());
    expect(st.careerStep).toBe(1);
    expect(view).not.toHaveProperty('careerGold');
    expect(st.gold).toBe(plain.gold);
    expect(st.goldEarned).toBe(plain.goldEarned);
  });
  it('the Weekend Bonus doubles the match reward, not the first-win gold', () => {
    const st = newProfileStats(), plain = newProfileStats();
    const { view } = settleGame(st, game(), ctx(first.id, 2));
    settleGame(plain, game(), ctx(undefined, 2));
    expect(view?.careerGold).toBe(first.firstWinGold);
    expect(st.gold).toBe(plain.gold + first.firstWinGold);
  });
  it('a win over a beaten opponent pays only the normal match reward', () => {
    const st = { ...newProfileStats(), careerStep: 3 }, plain = newProfileStats();
    const { view } = settleGame(st, game(), ctx(first.id));
    settleGame(plain, game(), ctx());
    expect(st.careerStep).toBe(3);
    expect(view).not.toHaveProperty('careerGold');
    expect(st.gold).toBe(plain.gold);
  });
  it('a win over a locked opponent changes no progress and pays no career gold', () => {
    const st = newProfileStats();
    const { view } = settleGame(st, game(), ctx(second.id));
    expect(st).not.toHaveProperty('careerStep');
    expect(view).not.toHaveProperty('careerGold');
  });
  it('a loss changes nothing: the step stays absent and no career gold is paid', () => {
    const st = newProfileStats();
    const { view } = settleGame(st, game({ winner: 1 }), ctx(first.id));
    expect(st).not.toHaveProperty('careerStep');
    expect(view).not.toHaveProperty('careerGold');
  });
  it('only a bot game moves the career', () => {
    const st = newProfileStats();
    settleGame(st, game({ mode: '2p' }), ctx(first.id));
    expect(st).not.toHaveProperty('careerStep');
  });
  it('merging two saves keeps the higher step and pays no gold', () => {
    const a = { ...newProfileStats(), gold: 10, careerStep: 2 }, b = { ...newProfileStats(), gold: 999, careerStep: 7 };
    expect(mergeStats(a, b)).toMatchObject({ careerStep: 7, gold: 10 });
    expect(mergeStats(b, a)).toBeNull();   // the winner already holds the higher step
    const { careerStep: _, ...none } = a;
    expect(mergeStats(none, b)).toMatchObject({ careerStep: 7, gold: 10 });
    expect(mergeStats(b, none)).toBeNull();
  });
});

describe('a boss match counts as a bot match of its level', () => {
  const boss = CAREER[0].opponents[4];
  const rules = careerRuleInputs(boss);
  it('plays the boss rules with custom mode on, one set mode and no turbo', () => {
    expect(rules).toEqual({ mode: 'bot', custom: boss.rules, turbo: false, setsMode: 1 });
    expect(rules.custom).not.toBe(boss.rules);
  });
  it('counts for the bot quest of its level and the bot statistics', () => {
    const def = questDefinition('D04')!;
    const q: QuestInstance = { id: 'q', typeId: 'D04', slot: def.slot, target: 9, gold: def.gold, progress: 0, distinct: [], params: { botLevel: boss.level } };
    const capture: QuestMatchCapture = { matchId: 'm', profileId: 'p', side: 0, sequence: 1, instanceIds: [], rules, loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: boss.level };
    expect(questEligible(q, capture)).toBe(true);
    expect(questIncrement(q, capture, { endKind: 'normal', winner: 0, setScores: [[15, 3], [15, 4]], touches: [9, 7], smashes: [2, 1] })).not.toBe(0);
    const played = matchResultOf({ winner: 0, state: { score: [0, 0], sets: [2, 0], setScores: [[15, 3], [15, 4]], maxDeficit: [0, 0], playSeconds: 90 }, stats: ST }, { mode: 'bot', rules, botLevel: boss.level });
    const st = { ...newProfileStats(), careerStep: 4 };
    const { view } = settleGame(st, { kind: 'game', name: 'Ann', side: 0, result: played, base: BASE, full: true }, ctx(boss.id));
    expect(st.botWins[boss.level]).toBe(1);
    expect(st).toMatchObject({ games: 1, wins: 1, careerStep: 5 });
    expect(view?.careerGold).toBe(boss.firstWinGold);
  });
});
