import { expect, it } from 'vitest';
import { activateQuests } from '../../../src/profile/quest-model';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import { parseQuestState } from '../../../src/storage/quest-codec';
const monday = Date.parse('2026-11-16T12:00:00Z');
const inventory = { colors: ['Blau', 'Rot', 'Grün'], items: ['bumps'], balls: ['ball:logo'] };
const activate = (profileId: string, owned = inventory, now = monday) => activateQuests(undefined, {
  profileId, now, zone: 'Europe/Berlin', inventory: owned, intentional: false,
}).state;
it('keeps Custom draws rare across independent profiles without changing the slot budget', () => {
  const sample = 1000;
  let dailyCustom = 0, weeklyCustom = 0;
  const boards = new Set<string>();
  for (let i = 0; i < sample; i++) {
    const state = activate(`distribution-${i}`);
    const daily = state.daily.quests, weekly = state.weekly.quests;
    dailyCustom += daily.filter(q => questDefinition(q.typeId)?.family === 'custom').length;
    weeklyCustom += weekly.filter(q => questDefinition(q.typeId)?.family === 'custom').length;
    expect(daily.map(q => q.slot)).toEqual(['A', 'B', 'C']);
    expect(weekly.map(q => q.slot)).toEqual(['R', 'S', 'T', 'U', 'V']);
    expect(daily.reduce((sum, q) => sum + q.gold, 0)).toBe(30);
    // Three 100-gold and two 150-gold quests: each pays like the old weekly slots (#1352).
    expect(weekly.map(q => q.gold)).toEqual([100, 100, 100, 150, 150]);
    expect(new Set(weekly.map(q => q.typeId)).size).toBe(5);
    boards.add([...daily, ...weekly].map(q => `${q.typeId}:${q.target}`).join(','));
  }
  // This fixed cohort also pins the current hash-based RNG; changing it requires checking these bounds again.
  // It detects accidental family removal, inverted odds or an unweighted catalogue.
  expect(dailyCustom / sample).toBeGreaterThan(0.15);
  expect(dailyCustom / sample).toBeLessThan(0.25);
  // Three 100-gold slots draw Custom at 25 % each, plus a fallback when the ordinary pool runs dry.
  expect(weeklyCustom / sample).toBeGreaterThan(0.65);
  expect(weeklyCustom / sample).toBeLessThan(0.95);
  expect(boards.size).toBeGreaterThan(900);
});
it('retains complete offline boards with empty inventory and canonicalizes owned pools', () => {
  const empty = { colors: [], items: [], balls: [] };
  for (let i = 0; i < 100; i++) {
    const state = activate(`fallback-${i}`, empty);
    expect(state.daily.quests).toHaveLength(3);
    expect(state.weekly.quests).toHaveLength(5);
    expect(new Set(state.weekly.quests.map(q => q.typeId)).size).toBe(5);
    for (const q of [...state.daily.quests, ...state.weekly.quests]) {
      expect(['D05', 'D06', 'D07', 'W02', 'W15', 'W16']).not.toContain(q.typeId);
    }
  }
  expect(activate('same', { colors: ['Rot', 'Blau', 'Grün', 'Blau'], items: ['bumps', 'bumps'], balls: inventory.balls }))
    .toEqual(activate('same'));
});
it('fills five distinct weekly quests late in the week, when W01 cannot be drawn', () => {
  const sunday = Date.parse('2026-11-22T12:00:00Z');
  for (let i = 0; i < 200; i++) {
    const weekly = activate(`late-${i}`, { colors: [], items: [], balls: [] }, sunday).weekly.quests;
    expect(weekly).toHaveLength(5);
    expect(new Set(weekly.map(q => q.typeId)).size).toBe(5);
    expect(weekly.map(q => q.typeId)).not.toContain('W01');
  }
});
it('keeps a two-quest week saved before #1352 until it ends, then draws five', () => {
  const board = activate('mid-week');
  const old = structuredClone(board);
  old.weekly.quests = old.weekly.quests.filter(q => q.slot === 'R' || q.slot === 'V');
  old.weekly.quests[1]!.progress = 1;   // the V row: always a counting quest
  expect(parseQuestState(JSON.parse(JSON.stringify(old)))).toEqual(old);
  const wednesday = Date.parse('2026-11-18T12:00:00Z'), nextMonday = Date.parse('2026-11-23T12:00:00Z');
  const input = { profileId: 'mid-week', zone: 'Europe/Berlin', inventory, intentional: false };
  const same = activateQuests(old, { ...input, now: wednesday }).state;
  expect(same.weekly).toEqual(old.weekly);
  const next = activateQuests(same, { ...input, now: nextMonday }).state;
  expect(next.weekly.key).toBe('2026-11-23');
  expect(next.weekly.quests.map(q => q.slot)).toEqual(['R', 'S', 'T', 'U', 'V']);
  expect(parseQuestState(JSON.parse(JSON.stringify(next)))).toEqual(next);
});
it('rejects a weekly row in a slot of the other gold tier and a week of any other size', () => {
  const s = activate('tiers');
  const wrongTier = structuredClone(s);
  Object.assign(wrongTier.weekly.quests[1]!, { typeId: 'W05', target: 10, gold: 150, progress: 0, distinct: [], params: {} });
  expect(parseQuestState(wrongTier)).toBeNull();
  const three = structuredClone(s);
  three.weekly.quests = three.weekly.quests.slice(0, 3);
  expect(parseQuestState(three)).toBeNull();
});
// #2490: a wear quest names the base item; an item owned in several colours is one candidate, so its colours do not raise its odds.
it('assigns D06 a base item, one candidate per item whatever colours of it are owned', () => {
  const colours = { ...inventory, items: ['bumps', 'cap', 'cap:gelb', 'cap:lila', 'cap:rot', 'headband:rot'] };
  const bases = { ...inventory, items: ['bumps', 'cap', 'headband'] };
  let drawn = 0;
  for (let i = 0; i < 300; i++) {
    const state = activate(`wear-${i}`, colours);
    expect(state, `wear-${i}`).toEqual(activate(`wear-${i}`, bases));
    for (const q of [...state.daily.quests, ...state.weekly.quests].filter(q => q.typeId === 'D06')) {
      expect(['bumps', 'cap', 'headband']).toContain(q.params.item);
      drawn++;
    }
  }
  expect(drawn).toBeGreaterThan(10);
});
