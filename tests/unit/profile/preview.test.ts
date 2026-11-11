import { describe, expect, it } from 'vitest';
import { newProfileStats } from '../../../src/profile/model';
import { previewRunningGame } from '../../../src/profile/preview';

const running = { points: [9, 6] as [number, number], stats: { longest: 12, rally: 0, smashes: [4, 1] as [number, number], faults: [2, 0] as [number, number], touches: [30, 25] as [number, number] }, playSeconds: 75.4 };

describe('previewRunningGame', () => {
  it('does not mutate the stored stats', () => {
    const st = newProfileStats();
    st.points = 5; st.secret = { owl: 1 }; st.botWins = [1, 2, 3];
    const frozen = structuredClone(st);
    const preview = previewRunningGame(st, 0, running);
    expect(st).toEqual(frozen);
    expect(preview).not.toBe(st);
    expect(preview.botWins).not.toBe(st.botWins);
  });
  it('adds the observed counters of the given side', () => {
    const st = newProfileStats(); st.longestRally = 5; st.seconds = 100;
    expect(previewRunningGame(st, 1, running)).toMatchObject({ points: 6, pointsAgainst: 9, touches: 25, smashes: 1, faults: 0, longestRally: 12, seconds: 175, maxSmashGame: 1 });
  });
  it('leaves the result-dependent values as stored', () => {
    const st = newProfileStats(); st.games = 3; st.wins = 2; st.losses = 1; st.streak = 2; st.bestStreak = 2; st.xp = 40; st.gold = 7;
    expect(previewRunningGame(st, 0, running)).toMatchObject({ games: 3, wins: 2, losses: 1, streak: 2, bestStreak: 2, xp: 40, gold: 7, shutouts: 0, comebacks: 0, cleanWins: 0, botWins: [0, 0, 0] });
  });
});
