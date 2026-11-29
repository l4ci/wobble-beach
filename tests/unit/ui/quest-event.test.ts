import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import { loadLangWithFallback, setLang, t } from '../../../src/i18n';
import { calendarAt } from '../../../src/profile/quest-calendar';
import { questClaimCount, questLineRow, questOpenCount, questsAllCredited } from '../../../src/ui/components/quests';
import { questHelpWhat, questParamName } from '../../../src/ui/components/quest-help';

// One feature file, not the per-component quest suites (#1662): the W15 text, help and event-end cases share the event
// clock below and cross the quest list and the quest help; split by component, each suite would copy it.
// The event of UTC week 2026-11-23 (Jupiter) ends Monday 2026-11-30 00:00 UTC.
const EVENT_END = Date.UTC(2026, 10, 30);
const w15 = (extra: Partial<QuestInstance> = {}): QuestInstance =>
  ({ id: 'p:W15:V', typeId: 'W15', slot: 'V', target: 3, gold: 150, progress: 0, distinct: [], params: { eventWeek: '2026-11-23', eventId: 'jupiter' }, ...extra });
const ZONE = 'America/Los_Angeles';
const reset = calendarAt(EVENT_END - 3600000, ZONE).nextWeekly;
const during = EVENT_END - 2 * 86400000, after = EVENT_END + 3600000;

beforeAll(async () => { await loadLangWithFallback('de'); await loadLangWithFallback('en'); });
afterEach(() => setLang('en'));

describe('W15 text', () => {
  it('names the event in the goal and the help (en, de)', () => {
    setLang('en');
    expect(questParamName(w15())).toBe(t('event.name.jupiter'));
    expect(t('quests.goal.W15', { name: 'Jupiter' })).toBe('Play the Jupiter event');
    expect(questHelpWhat(w15())).toContain('Jupiter');
    setLang('de');
    expect(t('quests.goal.W15', { name: 'Jupiter' })).toContain('Jupiter');
    expect(t('quests.goal.W15', { name: 'Jupiter' })).not.toBe('Play the Jupiter event');
    expect(questLineRow(w15(), [], 'clock', false, { now: during, reset })).toContain(t('quests.goal.W15', { name: t('event.name.jupiter') }));
  });
});

describe('W15 row', () => {
  it('shows the deadline only when the event ends before the reset', () => {
    expect(questLineRow(w15(), [], 'clock', false, { now: during, reset })).toContain(`data-quest-ends="${EVENT_END}"`);
    expect(questLineRow(w15(), [], 'clock', false, { now: during, reset: EVENT_END })).not.toContain('data-quest-ends');
    const daily: QuestInstance = { ...w15(), typeId: 'D02', params: {} };
    expect(questLineRow(daily, [], 'clock', false, { now: during, reset })).not.toContain('data-quest-ends');
  });
  it('is ended after the event: no claim button, text instead of gold', () => {
    const row = questLineRow(w15({ progress: 3 }), [], 'clock', false, { now: after, reset });
    expect(row).toContain('data-quest-status="ended"');
    expect(row).not.toContain('data-quest-claim');
    expect(row).toContain(t('quests.ended'));
    expect(row).not.toContain('data-quest-ends');
  });
  it('keeps a credited quest credited after the event', () => {
    expect(questLineRow(w15({ progress: 3, receipt: 'r' }), [], 'clock', false, { now: after, reset })).toContain('data-quest-status="credited"');
  });
});

describe('ended quests in the counts', () => {
  const state = (...weekly: QuestInstance[]): QuestState => ({ schemaVersion: 1, settlementSequence: 0, zone: ZONE, archived: [],
    daily: { key: '2026-11-23', kind: 'daily', catalogueVersion: 1, quests: [] }, weekly: { key: '2026-11-23', kind: 'weekly', catalogueVersion: 2, quests: weekly } });
  it('excludes an ended quest from open, claim and all-credited', () => {
    const open = state(w15()), done = state(w15({ progress: 3 }));
    expect(questOpenCount(open, during)).toBe(1);
    expect(questOpenCount(open, after)).toBe(0);
    expect(questClaimCount(done, during)).toBe(1);
    expect(questClaimCount(done, after)).toBe(0);
    const paid = w15({ id: 'p:W05:U', typeId: 'W05', slot: 'U', params: {}, progress: 1, receipt: 'r' } as Partial<QuestInstance>);
    expect(questsAllCredited(state(w15(), paid), [], during)).toBe(false);
    expect(questsAllCredited(state(w15(), paid), [], after)).toBe(true);
  });
});
