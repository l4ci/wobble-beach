import { describe, expect, it } from 'vitest';
import { boardCue, cardReward, jumpOffset } from '../../../src/ui/components/award-presenter';
import type { GameAwardView, LevelSegment } from '../../../src/profile/economy';

const award = (extra: Partial<GameAwardView> = {}): GameAwardView => ({ name: 'Ann', xp: 40, gold: 0, xpBefore: 0, xpAfter: 40, ...extra });
const ONE: LevelSegment[] = [{ level: 3, from: 0.2, to: 0.6 }];
const UP: LevelSegment[] = [{ level: 3, from: 0.5, to: 1 }, { level: 4, from: 0, to: 0.5 }];

/** #2300: the result board names its biggest reward and sounds it when the bar shows it. */
describe('result board reward sound', () => {
  it('a card announces its biggest reward: item over level-up over gold', () => {
    expect(cardReward(award(), ONE)).toBeNull();
    expect(cardReward(award({ gold: 5 }), ONE)).toBe('gold');
    expect(cardReward(award({ firstWinGold: 20 }), ONE)).toBe('gold');
    expect(cardReward(award({ gold: 5 }), UP)).toBe('levelUp');
    expect(cardReward(award({ gold: 5, levelItems: ['cap:gold'] }), UP)).toBe('item');
  });

  it('gold sounds as the bar lands, a level-up as the number pops', () => {
    expect(boardCue([{ reward: 'gold', segs: ONE }])).toEqual({ reward: 'gold', ms: 500 + 1600 });
    expect(boardCue([{ reward: 'levelUp', segs: UP }])).toEqual({ reward: 'levelUp', ms: 500 + jumpOffset(UP)! * 1600 });
  });

  it('two cards play one sound: the bigger reward, at its earlier moment', () => {
    const early: LevelSegment[] = [{ level: 3, from: 0.9, to: 1 }, { level: 4, from: 0, to: 0.9 }];
    expect(boardCue([{ reward: 'gold', segs: ONE }, { reward: 'levelUp', segs: UP }])?.reward).toBe('levelUp');
    expect(boardCue([{ reward: 'levelUp', segs: UP }, { reward: 'levelUp', segs: early }])?.ms).toBe(500 + jumpOffset(early)! * 1600);
    expect(boardCue([{ reward: null, segs: ONE }, { reward: null, segs: ONE }])).toBeNull();
  });
});
