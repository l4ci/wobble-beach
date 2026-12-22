import { describe, expect, it } from 'vitest';
import { newProfileStats } from '../../../src/profile/model';
import { thresholdFor } from '../../../src/profile/economy';
import { settleGame, type Outcome } from '../../../src/profile/settle';

const game = (xp: number): Outcome => ({ kind: 'game', name: 'Ada', side: 0, full: true, base: { gold: 0, xp },
  result: { winner: 1, score: [0, 15], points: [0, 15], sets: [0, 1], stats: { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] },
    maxDeficit: [0, 0], playSeconds: 30, level: 0, mode: 'bot', turbo: false, setsMode: 1 } });

describe('settled rarity openings', () => {
  it.each([[9, 10, ['shell']], [9, 21, ['shell', 'starfish']], [29, 30, ['pearl']], [10, 11, []], [1, 2, []]] as const)(
    'level %i to %i opens only the gates crossed', (from, to, expected) => {
      const st = { ...newProfileStats(), xp: thresholdFor(from) };
      const result = settleGame(st, game(thresholdFor(to) - st.xp), { hour: 12, inventory: [] });
      expect(result).toHaveProperty('raritiesOpened', expected);
    });
  it('a forfeit opens no rarity', () => {
    expect(settleGame(newProfileStats(), { kind: 'forfeit', name: 'Ada', side: 0, winner: 0, full: true }, { hour: 12, inventory: [] }))
      .toHaveProperty('raritiesOpened', []);
  });
});
