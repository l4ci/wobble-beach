import type { QuestInstance, QuestTypeId } from '../../src/config/quests';
import type { QuestUi } from '../../src/ui/contracts/quests';

/** Today's three quests with the first `done` finished, for the home screen; the quest cases have the full boards. */
export function questsToday(done: number): QuestUi {
  const quests = (['D02', 'D13', 'D10'] as QuestTypeId[]).map((typeId, i): QuestInstance => ({ id: `today:${typeId}`, typeId, slot: 'A', target: 3, gold: 5, progress: i < done ? 3 : 0, distinct: [], params: {}, ...(i < done && { receipt: `paid:${typeId}` }) }));
  const state = { schemaVersion: 1 as const, settlementSequence: 0, zone: 'UTC', daily: { key: '2026-11-14', kind: 'daily' as const, catalogueVersion: 1 as const, quests, ...(done === quests.length && { bonus: 'paid:bonus' }) }, weekly: { key: '2026-11-09', kind: 'weekly' as const, catalogueVersion: 1 as const, quests: [] }, archived: [] };
  return { view: () => ({ state, status: 'saved', pendingReceiptIds: [] }), subscribe: () => () => {}, retry: () => Promise.resolve(), refresh: () => Promise.resolve(), claim: () => Promise.resolve(0) };
}
