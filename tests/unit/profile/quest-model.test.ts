import { describe, expect, it } from 'vitest';
import { activateQuests } from '../../../src/profile/quest-model';
import { captureQuestMatch, settleQuestMatch } from '../../../src/profile/quest-model';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import type { QuestMatchResult } from '../../../src/config/quests';
const input = {
  profileId: 'alice', now: 1794826800000, zone: 'Europe/Berlin', inventory: { colors: ['Blau'], items: ['bumps'], balls: ['ball:logo'] }
};
describe('quest assignment contract', () => {
  it('assigns three daily and five weekly quests with fixed reward caps', () => {
    const { state } = activateQuests(undefined, input);
    expect(state.schemaVersion).toBe(1);
    expect(state.daily.quests).toHaveLength(3);
    expect(state.weekly.quests).toHaveLength(5);
    expect(state.daily.quests.reduce((n, q) => n + q.gold, 0)).toBe(30);
  });
});
it('freezes assignments and the first zone on refresh and backward clock changes', () => {
  const first = activateQuests(undefined, input).state;
  const second = activateQuests(first, { ...input, now: input.now - 86400000, zone: 'America/New_York' }).state;
  expect(second.daily).toEqual(first.daily);
  expect(second.weekly).toEqual(first.weekly);
  expect(second.zone).toBe(input.zone);
  expect(activateQuests(undefined, input).state).toEqual(first);
});
it('draws for today when a device with its own clock held a later day or week (#3165)', () => {
  const ahead = activateQuests(undefined, { ...input, now: input.now + 30 * 86400000 }).state;
  const state = activateQuests(ahead, { ...input, ownClock: true }).state;
  const today = activateQuests(undefined, input).state;
  expect(state.daily).toEqual(today.daily);
  expect(state.weekly).toEqual(today.weekly);
});
it('keeps full weekly targets and gold in a late week and never rerolls on equipment changes', () => {
  const sun = { ...input, now: Date.parse('2026-11-15T12:00:00Z') };
  const first = activateQuests(undefined, sun).state;
  expect(first.weekly.quests.map(q => q.typeId)).not.toContain('W01');
  expect(first.weekly.quests.map(q => q.gold)).toEqual([100, 100, 100, 150, 150]);
  for (const q of first.weekly.quests) expect(questDefinition(q.typeId)!.targets).toContain(q.target);
  expect(activateQuests(first, { ...sun, inventory: { colors: ['Blau', 'Rot'], items: ['bumps', 'cap'], balls: ['ball:logo', 'ball:white'] } }).state).toEqual(first);
});
const matchInput = {
  matchId: 'game-1', profileId: 'alice', side: 1 as const, rules: {
    mode: 'bot' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT }
  }, loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: 1
};
const outcome: QuestMatchResult = {
  endKind: 'normal', setScores: [[15, 12], [10, 15], [13, 15]], winner: 1, touches: [0, 50], smashes: [0, 10]
};
it('credits capped fixed gold once and rejects duplicate partial progress', () => {
  const state = activateQuests(undefined, input).state;
  state.daily.quests = [{
      id: 'alice:q', typeId: 'D02', slot: 'A', target: 50, gold: 5, progress: 0, distinct: [], params: {}
    }];
  state.weekly.quests = [];
  const capture = captureQuestMatch(state, matchInput);
  const first = settleQuestMatch(state, capture, outcome);
  expect(first.state.daily.quests[0]!.progress).toBe(42);
  expect(first.gold).toBe(0);
  expect(settleQuestMatch(first.state, capture, outcome)).toEqual({ state: first.state, gold: 0 });
  const next = captureQuestMatch(first.state, { ...matchInput, matchId: 'game-2' });
  const second = settleQuestMatch(first.state, next, outcome);
  expect(second.state.daily.quests[0]!.progress).toBe(50);
  expect(second.gold).toBe(5);
  expect(second.state.daily.quests[0]!.receipt).toBe('quest:alice:q');
  expect(settleQuestMatch(second.state, next, outcome).gold).toBe(0);
  expect(state.daily.quests[0]!.progress).toBe(0);
});
it('redraws an emptied weekly list under its stored key, and never moves that key backward', () => {
  const sun = { ...input, now: Date.parse('2026-11-15T12:00:00Z') };
  const state = activateQuests(undefined, sun).state;
  state.weekly.quests = [];
  const same = activateQuests(state, sun).state.weekly;
  expect(same.key).toBe('2026-11-09');
  expect(same.quests.map(q => q.gold)).toEqual([100, 100, 100, 150, 150]);
  const back = activateQuests(state, { ...sun, now: Date.parse('2026-11-02T12:00:00Z') }).state.weekly;
  expect(back.key).toBe('2026-11-09');
  expect(back.quests).toHaveLength(5);
});
it('retains only captured old periods and credits their start equipment across reset', () => {
  const state = activateQuests(undefined, { ...input, now: Date.parse('2026-11-14T22:58:00Z') }).state;
  state.daily.quests = [{
      id: 'alice:old', typeId: 'D05', slot: 'B', target: 1, gold: 10, progress: 0, distinct: [], params: { color: 'Blau' }
    }];
  const capture = captureQuestMatch(state, matchInput);
  matchInput.loadout.color = 'Rot';
  expect(capture.loadout.color).toBe('Blau');
  matchInput.loadout.color = 'Blau';
  const refreshed = activateQuests(state, { ...input, now: Date.parse('2026-11-15T00:30:00Z'), inFlightInstanceIds: capture.instanceIds }).state;
  const paid = settleQuestMatch(refreshed, capture, outcome);
  expect(paid.gold).toBeGreaterThanOrEqual(10);
  expect(paid.state.daily.quests.every(q => q.progress === 0)).toBe(true);
  expect(paid.state.archived[0]!.quests[0]!.receipt).toBeTruthy();
  expect(activateQuests(paid.state, { ...input, now: Date.parse('2026-11-15T00:30:00Z') }).state.archived).toEqual([]);
  const manyDays = activateQuests(refreshed, { ...input, now: Date.parse('2026-11-23T00:30:00Z'), inFlightInstanceIds: capture.instanceIds }).state;
  expect(manyDays.archived.length).toBeLessThanOrEqual(2);
});
it('has the approved catalogue size and fixed full-week budget', async () => {
  const { QUEST_CATALOGUE } = await import('../../../src/profile/quest-catalogue');
  expect(QUEST_CATALOGUE.filter(q => q.id[0] === 'D')).toHaveLength(20);
  // 14 weekly types, the event quest W15 (#1586) and the run quests W16 and W17 (#3100); the board keeps five slots and its 600 gold.
  expect(QUEST_CATALOGUE.filter(q => q.id[0] === 'W')).toHaveLength(17);
  const monday = activateQuests(undefined, { ...input, now: Date.parse('2026-11-16T12:00:00Z') }).state;
  expect(monday.weekly.quests.reduce((n, q) => n + q.gold, 0)).toBe(600);
});
it('never loses receipts or pays again when a removed cosmetic needs repair', () => {
  const state = activateQuests(undefined, input).state;
  state.daily.quests = [{
      id: 'retained', typeId: 'D06', slot: 'B', target: 1, gold: 10, progress: 1, distinct: [], params: { item: 'removed' }, receipt: 'quest:retained'
    }];
  const updated = activateQuests(state, input);
  expect(updated.gold).toBe(0);
  expect(updated.state.daily.quests[0]).toMatchObject({
    id: 'retained', typeId: 'D08', gold: 10, progress: 1, receipt: 'quest:retained', goalUpdated: true
  });
});
it('records intentional distinct visits only, caps and credits them once', () => {
  const now = Date.parse('2026-11-16T12:00:00Z');
  const state = activateQuests(undefined, { ...input, now }).state;
  state.weekly.quests = [{
      id: 'visits', typeId: 'W01', slot: 'R', target: 3, gold: 30, progress: 0, distinct: [], params: {}
    }];
  const background = activateQuests(state, { ...input, now, intentional: false });
  expect(background.state.weekly.quests[0]!.progress).toBe(0);
  const monday = activateQuests(background.state, { ...input, now });
  expect(activateQuests(monday.state, { ...input, now }).state.weekly.quests[0]!.progress).toBe(1);
  const tuesday = activateQuests(monday.state, { ...input, now: now + 86400000 });
  expect(activateQuests(tuesday.state, { ...input, now }).state.weekly.quests[0]!.progress).toBe(2);
  const wednesday = activateQuests(tuesday.state, { ...input, now: now + 2 * 86400000 });
  expect(wednesday.gold).toBe(30);
  expect(wednesday.state.weekly.quests[0]!.progress).toBe(3);
  expect(activateQuests(wednesday.state, { ...input, now: now + 3 * 86400000 }).gold).toBe(0);
  expect(wednesday.state.weekly.quests[0]!.distinct).toHaveLength(3);
});
it('fails closed when sequence space is exhausted or an invalid complete quest sees a nonnormal end', () => {
  const state = activateQuests(undefined, input).state;
  expect(() => captureQuestMatch({ ...state, settlementSequence: Number.MAX_SAFE_INTEGER }, matchInput)).toThrow(RangeError);
  state.daily.quests = [{
      id: 'uncredited', typeId: 'D01', slot: 'A', target: 1, gold: 5, progress: 1, distinct: [], params: {}
    }];
  state.weekly.quests = [];
  const capture = captureQuestMatch(state, matchInput);
  expect(settleQuestMatch(state, capture, { ...outcome, endKind: 'afk' }).gold).toBe(0);
  expect(settleQuestMatch(state, { ...capture, sequence: Number.MAX_SAFE_INTEGER + 1 }, outcome)).toEqual({ state, gold: 0 });
});
it.each([
  { typeId: 'D05', params: { color: 'Gold' } },
  { typeId: 'D06', params: { item: 'cap' } },
  { typeId: 'D07', params: { ball: 'ball:white' } },
])('retains $typeId when its canonical cosmetic is absent from the current inventory', ({ typeId, params }) => {
  const state = activateQuests(undefined, input).state;
  Object.assign(state.daily.quests[1]!, {
    typeId, target: 2, progress: 1, params
  });
  const assigned = structuredClone(state.daily.quests[1]);
  const refreshed = activateQuests(state, { ...input, inventory: { colors: [], items: [], balls: [] } });
  expect(refreshed.state.daily.quests[1]).toEqual(assigned);
  expect(refreshed.gold).toBe(0);
});
it('preserves the assigned W02 goal when the owned colour pool shrinks', () => {
  const state = activateQuests(undefined, input).state;
  Object.assign(state.weekly.quests[0]!, {
    typeId: 'W02', target: 3, progress: 1, distinct: ['Blau'], params: {}
  });
  const assigned = structuredClone(state.weekly.quests[0]);
  const refreshed = activateQuests(state, { ...input, inventory: { colors: ['Blau'], items: [], balls: [] } });
  expect(refreshed.state.weekly.quests[0]).toEqual(assigned);
  expect(refreshed.gold).toBe(0);
});
it.each([
  { typeId: 'D05', params: { color: 'Removed colour' } },
  { typeId: 'D06', params: { item: 'removed-item' } },
  { typeId: 'D07', params: { ball: 'ball:removed' } },
])('repairs $typeId only when the saved cosmetic no longer exists in the catalogue', ({ typeId, params }) => {
  const state = activateQuests(undefined, input).state;
  Object.assign(state.daily.quests[1]!, {
    typeId, target: 2, progress: 1, params
  });
  const assigned = structuredClone(state.daily.quests[1]!);
  const refreshed = activateQuests(state, input);
  expect(refreshed.state.daily.quests[1]).toEqual({
    ...assigned, typeId: 'D08', params: {}, goalUpdated: true
  });
  expect(refreshed.gold).toBe(0);
});
describe('wear quest D06: any colour of the named item counts (#2490)', () => {
  /** Progress of a one-match D06 quest for `target` after a won bot match wearing `worn`. */
  const progressWearing = (target: string, worn: string[]): number => {
    const state = activateQuests(undefined, input).state;
    state.daily.quests = [{ id: 'alice:wear', typeId: 'D06', slot: 'B', target: 1, gold: 10, progress: 0, distinct: [], params: { item: target } }];
    state.weekly.quests = [];
    const capture = captureQuestMatch(state, { ...matchInput, loadout: { ...matchInput.loadout, items: ['bumps', ...worn] } });
    return settleQuestMatch(state, capture, outcome).state.daily.quests[0]!.progress;
  };
  it.each([
    { target: 'cap', worn: 'cap', why: 'the named item itself' },
    { target: 'cap', worn: 'cap:rot', why: 'AC-1: another colour of the named item' },
    { target: 'cap', worn: 'cap:gold', why: 'the gold level colour of the named item' },
    { target: 'cap:rot', worn: 'cap', why: 'AC-2: a stored variant target, worn as the base item' },
    { target: 'cap:rot', worn: 'cap:gelb', why: 'AC-2: a stored variant target, worn in another colour' },
    { target: 'cap:rot', worn: 'cap:rot', why: 'a stored variant target, worn in its own colour' },
  ])('counts $worn for target $target ($why)', ({ target, worn }) => {
    expect(progressWearing(target, [worn])).toBe(1);
  });
  it.each([
    { target: 'cap', worn: ['headband:rot'] },
    { target: 'cap:rot', worn: ['headband'] },
    { target: 'headband', worn: ['cap', 'cap:rot'] },
    { target: 'cap', worn: [] },
  ])('AC-5: does not count $worn for target $target', ({ target, worn }) => {
    expect(progressWearing(target, worn)).toBe(0);
  });
});
