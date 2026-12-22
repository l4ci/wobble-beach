import { describe, expect, it } from 'vitest';
import { newProfileStats } from '../../../src/profile/model';
import { settleGame, type Outcome } from '../../../src/profile/settle';
import { mergeStats } from '../../../src/storage/sync-core';
import { decodeStats, encodeStats } from '../../../src/storage/stats-codec';

const game = (): Extract<Outcome, { kind: 'game' }> => ({ kind: 'game', name: 'New player', side: 0, full: true,
  base: { gold: 15, xp: 55 }, result: { winner: 0, score: [15, 0], points: [15, 0], sets: [1, 0],
    stats: { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] },
    maxDeficit: [0, 0], playSeconds: 30, level: 0, mode: 'bot', turbo: false, setsMode: 1 } });
const ctx = () => ({ hour: 12, inventory: [] as string[] });

describe('profile first-win bonus', () => {
  it('pays 100 gold on the first completed bot win and never again after saving/reloading', () => {
    const st = newProfileStats();
    settleGame(st, game(), ctx());
    expect(st.gold).toBe(115);
    expect(st.goldEarned).toBe(115);
    const reloaded = decodeStats(encodeStats(st));
    settleGame(reloaded, game(), ctx());
    // Second match: 18 match gold (1.2x streak), 40 level gold, no second first-win payment.
    expect(reloaded.gold).toBe(173);
  });
});


describe('first-win eligibility and receipt', () => {
  it.each(['online', 'bot'] as const)('pays a completed %s win, even with short custom rules or past wins', mode => {
    const st = { ...newProfileStats(), wins: 9 };
    const o = game(); o.result.mode = mode; o.full = false;
    const settled = settleGame(st, o, ctx());
    expect(settled.view).toMatchObject({ gold: 15, firstWinGold: 100 });
    expect(st.gold).toBe(115);
  });

  it.each(['loss', '2p', 'tournament', 'bots', 'bot-seat', 'afk', 'departure', 'forfeit'] as const)('%s does not consume the bonus', kind => {
    const st = newProfileStats(), o = game();
    let excluded: Outcome = o;
    if (kind === 'loss') o.result.winner = 1;
    else if (kind === '2p' || kind === 'tournament' || kind === 'bots') o.result.mode = kind;
    else if (kind === 'bot-seat') { o.side = 1; o.result.winner = 1; }
    else if (kind === 'forfeit') excluded = { kind, name: o.name, side: 0, winner: 0, full: true };
    else if (kind === 'afk' || kind === 'departure') excluded = { kind, name: o.name, side: 0, winner: 0, full: true, base: o.base,
      points: [5, 0], stats: o.result.stats, playSeconds: 30, receiptId: 'early' };
    expect(settleGame(st, excluded, ctx()).view?.firstWinGold).toBeUndefined();
    expect(st.firstWinGold).toBeUndefined();
    expect(settleGame(st, game(), ctx()).view?.firstWinGold).toBe(100);
  });

  it('keeps the bonus flat outside bot difficulty, streak and weekend factors', () => {
    const st = { ...newProfileStats(), rewardStreak: 1 };
    const settled = settleGame(st, game(), { ...ctx(), weekendFactor: 2 });
    expect(settled.award).toMatchObject({ gold: 36, xp: 132 });
    expect(settled.view).toMatchObject({ gold: 36, firstWinGold: 100, levelGold: 40 });
    expect(st).toMatchObject({ gold: 176, goldEarned: 176, firstWinGold: true });
  });

  it('can suppress local payout when the authoritative receipt is already paid', () => {
    const st = newProfileStats();
    expect(settleGame(st, game(), { ...ctx(), firstWinGold: false }).view?.firstWinGold).toBeUndefined();
    expect(st.gold).toBe(15);
    expect(st.firstWinGold).toBeUndefined();
  });

  it('keeps the receipt through a save merge without paying another award', () => {
    const winner = { ...newProfileStats(), gold: 10, goldEarned: 115 };
    const paid = { ...newProfileStats(), gold: 115, firstWinGold: true as const };
    expect(mergeStats(winner, paid)).toMatchObject({ gold: 10, firstWinGold: true });
    expect(mergeStats(paid, winner)).toBeNull();
  });

  it('keeps old saves byte-compatible and accepts only a true receipt', () => {
    const old = encodeStats(newProfileStats());
    expect(encodeStats(decodeStats(old))).toBe(old);
    for (const bad of [false, 0, 100, 'true', null, [], {}]) {
      expect(decodeStats(JSON.stringify({ firstWinGold: bad }))).not.toHaveProperty('firstWinGold');
    }
    expect(decodeStats('{"firstWinGold":true}').firstWinGold).toBe(true);
  });
});
