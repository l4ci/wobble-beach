import { expect, it } from 'vitest';
import { activateQuests } from '../../../src/profile/quest-model';
import { questDefinition } from '../../../src/profile/quest-catalogue';

const monday = Date.parse('2026-11-16T12:00:00Z');
const inventory = { colors: ['Blau', 'Rot', 'Grün'], items: ['bumps'], balls: ['ball:classic'] };
const activate = (profileId: string, owned = inventory) => activateQuests(undefined, {
  profileId, now: monday, zone: 'Europe/Berlin', inventory: owned, intentional: false,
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
    expect(weekly.map(q => q.slot)).toEqual(['R', 'V']);
    expect(daily.reduce((sum, q) => sum + q.gold, 0)).toBe(30);
    expect(weekly.reduce((sum, q) => sum + q.gold, 0)).toBe(80);
    boards.add([...daily, ...weekly].map(q => `${q.typeId}:${q.target}`).join(','));
  }
  // A fixed, large profile cohort detects accidental family removal, inverted odds or an unweighted catalogue.
  expect(dailyCustom / sample).toBeGreaterThan(0.15);
  expect(dailyCustom / sample).toBeLessThan(0.25);
  expect(weeklyCustom / sample).toBeGreaterThan(0.20);
  expect(weeklyCustom / sample).toBeLessThan(0.30);
  expect(boards.size).toBeGreaterThan(900);
  console.log(`QUEST MEASURE profiles=${sample} daily-custom=${dailyCustom}/${sample} weekly-custom=${weeklyCustom}/${sample} daily-slots=3 weekly-slots=2 gold=30/day+80/week=290/7days`);
});

it('retains complete offline boards with empty inventory and canonicalizes owned pools', () => {
  const empty = { colors: [], items: [], balls: [] };
  for (let i = 0; i < 100; i++) {
    const state = activate(`fallback-${i}`, empty);
    expect(state.daily.quests).toHaveLength(3);
    expect(state.weekly.quests).toHaveLength(2);
    for (const q of [...state.daily.quests, ...state.weekly.quests]) {
      expect(['D05', 'D06', 'D07', 'W02', 'W15', 'W16']).not.toContain(q.typeId);
    }
  }
  expect(activate('same', { colors: ['Rot', 'Blau', 'Grün', 'Blau'], items: ['bumps', 'bumps'], balls: inventory.balls }))
    .toEqual(activate('same'));
});
