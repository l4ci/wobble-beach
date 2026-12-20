import { describe, expect, it } from 'vitest';
import * as settlement from '../../../src/app/settlement';
import type { GameAwardView } from '../../../src/profile/economy';

// #2683 AC-2: the device shows a give-up as paid before the server answers. A refusal for good takes that back.
const card = { name: 'Ann', xp: 12, gold: 9 } as GameAwardView;
const session = (over: Partial<Parameters<typeof settlement.endUnpaid>[0]> = {}) => ({ mode: 'bot' as const, giveUp: { giver: 0 as const, ticketId: 't1' }, lastAwards: [card, null] as [GameAwardView | null, GameAwardView | null], ...over });

describe('a give-up that the server refused for good', () => {
  it('ends as unpaid: its result shows no reward', () => {
    const s = session(), shown = s.lastAwards;
    settlement.endUnpaid(s, 't1');
    expect(s.lastAwards).toEqual([null, null]);
    expect(s.lastAwards).not.toBe(shown);   // the board rebuilds its cards only for a new tuple
  });

  it('leaves the result of any other match alone', () => {
    const later = session({ giveUp: null }), other = session({ giveUp: { giver: 0, ticketId: 't2' } }), tournament = session({ mode: 'tournament' });
    for (const s of [later, other, tournament]) { settlement.endUnpaid(s, 't1'); expect(s.lastAwards).toEqual([card, null]); }
  });
});
