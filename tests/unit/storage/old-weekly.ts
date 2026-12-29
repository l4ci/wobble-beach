import type { QuestInstance, QuestPeriod, QuestState, QuestTypeId } from '../../../src/config/quests';
import { QUEST_MODIFIERS, questDefinition } from '../../../src/profile/quest-catalogue';

/** Weekly gold per slot under the old rules, before the full-week change (scaled by the days left). */
export const OLD_WEEKLY_GOLD = { R: 30, V: 50 } as const;
const WEEKLY_TYPES = Array.from({ length: 14 }, (_, i) => `W${String(i + 1).padStart(2, '0')}` as QuestTypeId);
/** Every weekly quest type that the catalogue defines. */
export const weeklyTypes = (slot: 'R' | 'V'): QuestTypeId[] => WEEKLY_TYPES.filter(id => questDefinition(id)?.slot === slot);

/**
 * One weekly row as the old code wrote it with `r` days left in the week: gold max(1, floor(g*r/7)) on the old
 * gold, target max(1, ceil(t*r/7)) of a catalogue target, W01 to W03 keeping the catalogue target.
 */
export function oldWeeklyRow(profile: string, key: string, typeId: QuestTypeId, r: number, catalogueTarget: number): QuestInstance {
  const def = questDefinition(typeId)!, slot = def.slot as 'R' | 'V';
  const keeps = ['W01', 'W02', 'W03'].includes(typeId);
  const params: QuestInstance['params'] = {};
  if (def.family === 'custom') {
    const [rule, value] = QUEST_MODIFIERS[Number(typeId.slice(1)) - 9]!;
    params.rule = rule;
    params.value = value;
  }
  return {
    id: `${profile}:weekly:${key}:${slot}`, typeId, slot, params, progress: 0, distinct: [],
    target: keeps ? catalogueTarget : Math.max(1, Math.ceil(catalogueTarget * r / 7)),
    gold: Math.max(1, Math.floor(OLD_WEEKLY_GOLD[slot] * r / 7)),
  };
}

/** Replaces both weekly rows of `state` by old-shape rows with `r` days left; `types` and `targets` pick the rows. */
export function withOldWeek(state: QuestState, r: number, types: [QuestTypeId, QuestTypeId] = ['W04', 'W05'], targets: [number, number] = [questDefinition(types[0])!.targets[0]!, questDefinition(types[1])!.targets[0]!]): QuestState {
  const profile = state.weekly.quests[0]!.id.split(':weekly:')[0]!;
  const weekly: QuestPeriod = { ...state.weekly, catalogueVersion: 1, quests: [oldWeeklyRow(profile, state.weekly.key, types[0], r, targets[0]), oldWeeklyRow(profile, state.weekly.key, types[1], r, targets[1])] };
  return { ...state, weekly };
}
