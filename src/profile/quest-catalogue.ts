import type { QuestSlot, QuestTier, QuestTypeId } from '../config/quests';

export interface QuestDefinition {
  id: QuestTypeId;
  /** Gold tier; a weekly instance may sit in any slot of this tier (`questTier`). */
  slot: QuestTier;
  targets: readonly number[];
  gold: number;
  family: 'ordinary' | 'custom';
  metric: 'matches' | 'points' | 'touches' | 'wins' | 'sets' | 'smashes' | 'dates' | 'colors' | 'levels';
  restriction: 'standard' | 'guarded' | 'custom' | 'visit';
}

const definition = (
  id: QuestTypeId,
  slot: QuestTier,
  targets: number[],
  metric: QuestDefinition['metric'],
  restriction: QuestDefinition['restriction'],
): QuestDefinition => ({
  id,
  slot,
  targets,
  metric,
  restriction,
  gold: ({ A: 5, B: 10, C: 15, R: 100, V: 150 })[slot],
  family: restriction === 'custom' ? 'custom' : 'ordinary',
});

export const QUEST_CATALOGUE: readonly QuestDefinition[] = [
  definition('D01', 'A', [1], 'matches', 'standard'),
  definition('D02', 'A', [10, 15, 20], 'points', 'standard'),
  definition('D03', 'A', [20, 30, 40], 'touches', 'standard'),
  definition('D04', 'A', [1], 'matches', 'guarded'),
  definition('D05', 'B', [1, 2], 'matches', 'guarded'),
  definition('D06', 'B', [1, 2], 'matches', 'guarded'),
  definition('D07', 'B', [1, 2], 'matches', 'guarded'),
  definition('D08', 'B', [1, 2], 'matches', 'standard'),
  definition('D09', 'C', [1, 2], 'wins', 'standard'),
  definition('D10', 'C', [2, 3], 'sets', 'standard'),
  definition('D11', 'C', [4, 6, 8], 'smashes', 'standard'),
  definition('D12', 'C', [1], 'matches', 'standard'),
  ...[13, 14, 15, 16, 17, 18].map(n => definition(`D${n}`, 'B', [1, 2], 'matches', 'custom')),
  definition('W01', 'R', [3, 4, 5], 'dates', 'visit'),
  definition('W02', 'R', [2, 3], 'colors', 'guarded'),
  definition('W03', 'R', [2, 3], 'levels', 'guarded'),
  definition('W04', 'R', [4, 5, 6], 'matches', 'guarded'),
  definition('W05', 'V', [10, 11, 12, 13, 14, 15], 'matches', 'standard'),
  definition('W06', 'V', [5, 6, 7, 8], 'wins', 'standard'),
  definition('W07', 'V', [150, 175, 200, 225], 'points', 'standard'),
  definition('W08', 'V', [8, 9, 10, 11, 12], 'sets', 'standard'),
  ...[9, 10, 11, 12, 13, 14].map(n => definition(`W${n.toString().padStart(2, '0')}`, 'R', [4, 5, 6], 'matches', 'custom')),
];

export const QUEST_MODIFIERS = [
  ['gravity', 1.4],
  ['gravity', 0.55],
  ['ball', 0.7],
  ['ball', 1.6],
  ['speed', 1.5],
  ['touches', 2],
] as const;

export const DAILY_SLOTS: readonly QuestSlot[] = ['A', 'B', 'C'];
export const WEEKLY_SLOTS: readonly QuestSlot[] = ['R', 'S', 'T', 'U', 'V'];
/** The two weekly slots of a week assigned before #1352; such a week stays playable until it ends. */
export const LEGACY_WEEKLY_SLOTS: readonly QuestSlot[] = ['R', 'V'];

export function questTier(slot: QuestSlot): QuestTier {
  return slot === 'S' || slot === 'T' ? 'R' : slot === 'U' ? 'V' : slot;
}

export function questDefinition(id: QuestTypeId): QuestDefinition | undefined {
  return QUEST_CATALOGUE.find(q => q.id === id);
}
