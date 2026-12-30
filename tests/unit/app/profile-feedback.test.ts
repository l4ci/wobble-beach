import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';


import { createProfileFeedback } from '../../../src/app/profile-feedback';
import { t } from '../../../src/i18n';
import type { Profile } from '../../../src/config/types';

const shown = () => vi.mocked(ports.toast).mock.calls.map(([c]) => c);
const unlock = { id: 'a1', icon: 'trophy', title: 'Title', sub: 'Sub', gold: 5 } as never;

const ports = { toast: vi.fn(), profileButton: vi.fn(), resultNotSaved: vi.fn() };
describe('profile feedback (toasts apart from the profile logic)', () => {
  const recorded: [string, string[]][] = [];
  const feedback = createProfileFeedback({ purist: false } as never, { record: (id, ids) => { recorded.push([id, [...ids]]); } }, ports);
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(ports.toast).mockClear(); recorded.length = 0; });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

  it('records unlocks at once and toasts them after 600 ms', () => {
    feedback.announceUnlocks('p1', [unlock]);
    expect(recorded).toEqual([['p1', ['a1']]]);
    expect(ports.toast).not.toHaveBeenCalled();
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

// The names of the achievements are late texts (#3122); the logo and the hidden things of the beach can unlock one before they are there.
describe('the unlock toast before the late texts are there', () => {
  const LATE = '../../../src/i18n/lang/de/late';
  afterEach(() => { vi.doUnmock(LATE); vi.resetModules(); vi.useRealTimers(); });

  async function fresh(late: () => Promise<unknown>) {
    vi.resetModules();
    vi.doMock(LATE, late);
    const i18n = await import('../../../src/i18n');
    await i18n.loadLang('de'); i18n.setLang('de');
    const { mutateWithUnlocks } = await import('../../../src/profile/achievements');
    const { newProfileStats } = await import('../../../src/profile/model');
    const { createProfileFeedback } = await import('../../../src/app/profile-feedback');
    const stats = newProfileStats(), toast = vi.fn();
    const { unlocks } = mutateWithUnlocks({ stats: () => stats, owned: () => ({ wardrobe: 0, sets: 0 }), name: 'Anna', withName: false }, st => { (st.secret ??= {}).logoball = 1; });
    expect(unlocks.map(u => u.id)).toEqual(['logoball']);
    vi.useFakeTimers();
    createProfileFeedback({ purist: false } as never, { record: () => {} }, { toast, profileButton: vi.fn(), resultNotSaved: vi.fn() }).announceUnlocks('p1', unlocks);
    return { i18n, toast };
  }

  it('waits for them and then shows the name', async () => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const { i18n, toast } = await fresh(async () => { await held; return vi.importActual(LATE); });
    await vi.advanceTimersByTimeAsync(600);
    expect(toast).not.toHaveBeenCalled();
    release();
    await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(toast.mock.calls[0][0]).toMatchObject({ title: i18n.t('ach.logoball.t0'), sub: i18n.t('screens.ach.secretUnlocked') });
    expect(toast.mock.calls[0][0].title).not.toContain('ach.');
  });

  it('shows the toast without the name when they do not arrive', async () => {
    const { i18n, toast } = await fresh(async () => { throw new Error('offline'); });
    await vi.advanceTimersByTimeAsync(600);
    await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(toast.mock.calls[0][0]).toMatchObject({ gain: 'achievement:ball', title: i18n.t('quests.title'), sub: '' });
  });
});
