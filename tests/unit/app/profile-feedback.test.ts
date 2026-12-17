import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));

import { toast } from '../../../src/ui/components/toast';
import { createProfileFeedback } from '../../../src/app/profile-feedback';
import { t } from '../../../src/i18n';
import type { Profile } from '../../../src/config/types';

const shown = () => vi.mocked(toast).mock.calls.map(([c]) => c);
const unlock = { id: 'a1', icon: 'trophy', title: 'Title', sub: 'Sub', gold: 5 } as never;

describe('profile feedback (toasts apart from the profile logic)', () => {
  const recorded: [string, string[]][] = [];
  const feedback = createProfileFeedback({ purist: false } as never, { record: (id, ids) => { recorded.push([id, [...ids]]); } });
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(toast).mockClear(); recorded.length = 0; });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

  it('records unlocks at once and toasts them after 600 ms', () => {
    feedback.announceUnlocks('p1', [unlock]);
    expect(recorded).toEqual([['p1', ['a1']]]);
    expect(toast).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(shown()).toEqual([expect.objectContaining({ title: 'Title', sub: 'Sub', merge: { kind: 'achievement-unlock:p1' } })]);
  });

  it('opens rarities between two levels after 600 ms', () => {
    feedback.announceRaritiesOpened('p1', ['shell']);
    vi.advanceTimersByTime(600);
    expect(shown()).toEqual([expect.objectContaining({ title: t('rarity.unlocked', { name: t('rarity.shell') }), merge: { kind: 'rarity-unlock:p1:shell' } })]);
  });

  it('says a quest claim needs a connection, was refused with its reason, or was not booked', () => {
    feedback.questNotBooked({ kind: 'offline' } as never);
    feedback.questNotBooked({ kind: 'refused', error: 'unfinished' } as never);
    feedback.questNotBooked({ kind: 'refused', error: 'whatever' } as never);
    expect(shown().map(c => (c as { title: string }).title)).toEqual([
      t('screens.shop.needsConnection'), t('quests.refused.unfinished'), t('quests.refused.other'),
    ]);
  });

  it('confirms a claim with its gold and merges gold credits per profile', () => {
    feedback.achievementClaimed('p1', 'trophy' as never, 'Name', 30);
    expect(shown()).toEqual([expect.objectContaining({ gain: 'trophy', sub: 'Name', sound: 'gold', merge: expect.objectContaining({ kind: 'gold-credit:p1', amount: 30 }) })]);
  });

  it('gives no purchase confirmation for an offline or not booked answer, and returns false', () => {
    const p = { id: 'p1' } as Profile;
    expect(feedback.purchaseFeedback(p, { kind: 'offline' }, 'Hat', 'sets' as never)).toBe(false);
    expect(feedback.purchaseFeedback(p, { kind: 'not-booked', result: { kind: 'offline' }, unlocks: [] } as never, 'Hat', 'sets' as never)).toBe(false);
    expect(shown().map(c => (c as { title: string }).title)).toEqual([t('screens.shop.needsConnection'), t('screens.shop.needsConnection')]);
  });

  it('confirms a bought item, runs its follow-up first and returns true', () => {
    const order: string[] = [];
    const p = { id: 'p1' } as Profile;
    expect(feedback.purchaseFeedback(p, { kind: 'bought', unlocks: [] }, 'Hat', 'sets' as never, () => order.push('bought'))).toBe(true);
    expect(order).toEqual(['bought']);
    expect(shown()).toEqual([expect.objectContaining({ title: t('screens.shop.toastBought'), sub: 'Hat', merge: { kind: 'purchase:p1' } })]);
  });
});
