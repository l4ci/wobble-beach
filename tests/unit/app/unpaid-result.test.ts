import { describe, expect, it } from 'vitest';
import * as settlement from '../../../src/app/settlement';
import type { GameAwardView } from '../../../src/profile/economy';

// #2683 AC-2, #2788 AC-7: the device shows a result as paid before the server answers. A refusal for good takes that back.
const card = { name: 'Ann', xp: 12, gold: 9 } as GameAwardView, other = { name: 'Ben', xp: 4, gold: 3 } as GameAwardView;
/** A session whose match ended on `ticketId` (null: on none), with its cards on the board. */
function session(ticketId: string | null) {
  const s = { matchIdentity: 1, lastAwards: [card, other] as [GameAwardView | null, GameAwardView | null] };
  if (ticketId !== null) settlement.matchAwards(s).ticketId = ticketId;
  return s;
}

describe('a local match that the server refused for good', () => {
  it('ends as unpaid: its result shows no reward', () => {
    const s = session('t1'), shown = s.lastAwards;
    settlement.endUnpaid(s, 't1', () => true);
    expect(s.lastAwards).toEqual([null, null]);
    expect(s.lastAwards).not.toBe(shown);   // the board rebuilds its cards only for a new tuple
  });

  it('keeps the card of a side the server does not book', () => {
    const s = session('t1');
    settlement.endUnpaid(s, 't1', side => side === 1);
    expect(s.lastAwards).toEqual([card, null]);
  });

  it('leaves the result of any other match alone', () => {
    const later = session('t1'); later.matchIdentity = 2;
    for (const s of [later, session('t2'), session(null)]) { settlement.endUnpaid(s, 't1', () => true); expect(s.lastAwards).toEqual([card, other]); }
  });
});
