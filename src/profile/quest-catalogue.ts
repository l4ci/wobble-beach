import { eventForWeek, weeklyEventAt } from '@wobble/shared/protocol';
import type { QuestEventDescriptor, QuestInstance, QuestPeriod, QuestSlot, QuestTier, QuestTypeId } from '../config/quests';
import { civilDay } from './quest-calendar';

export interface QuestDefinition {
  id: QuestTypeId;
  /** Gold tier; a weekly instance may sit in any slot of this tier (`questTier`). */
  slot: QuestTier;
  targets: readonly number[];
  gold: number;
  family: 'ordinary' | 'custom';
  metric: 'matches' | 'points' | 'touches' | 'wins' | 'sets' | 'smashes' | 'dates' | 'colors' | 'levels';
  /** `anyCustom`: counts each Custom match whatever its values (#2587); `standard` counts Custom rules only when they are mild (#1946). */
  restriction: 'standard' | 'anyCustom' | 'guarded' | 'custom' | 'visit' | 'event' | 'run';
  /** The first catalogue version that holds the type; a board of an older version never holds it. */
  since: 1 | 2 | 3;
}

const definition = (
  id: QuestTypeId,
  slot: QuestTier,
  targets: number[],
  metric: QuestDefinition['metric'],
  restriction: QuestDefinition['restriction'],
  since: QuestDefinition['since'] = 1,
): QuestDefinition => ({
  id,
  slot,
  targets,
  metric,
  restriction,
  since,
  gold: ({ A: 5, B: 10, C: 15, R: 100, V: 150 })[slot],
  family: restriction === 'custom' ? 'custom' : 'ordinary',
});

export const QUEST_CATALOGUE: readonly QuestDefinition[] = [
  definition('D01', 'A', [1], 'matches', 'standard'),
  definition('D02', 'A', [10, 15, 20], 'points', 'anyCustom'),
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
  // #3100: a run played, and a run with two won matches; W16 and W17 below are the weekly ones, with three.
  definition('D19', 'A', [1], 'matches', 'run', 3),
  definition('D20', 'C', [1], 'wins', 'run', 3),
  ...[13, 14, 15, 16, 17, 18].map(n => definition(`D${n}`, 'B', [1, 2], 'matches', 'custom')),
  definition('W01', 'R', [3, 4, 5], 'dates', 'visit'),
  definition('W02', 'R', [2, 3], 'colors', 'guarded'),
  definition('W03', 'R', [2, 3], 'levels', 'guarded'),
  definition('W04', 'R', [4, 5, 6], 'matches', 'guarded'),
  definition('W05', 'V', [10, 11, 12, 13, 14, 15], 'matches', 'standard'),
  definition('W06', 'V', [5, 6, 7, 8], 'wins', 'standard'),
  definition('W07', 'V', [150, 175, 200, 225], 'points', 'anyCustom'),
  definition('W08', 'V', [8, 9, 10, 11, 12], 'sets', 'standard'),
  ...[9, 10, 11, 12, 13, 14].map(n => definition(`W${n.toString().padStart(2, '0')}`, 'R', [4, 5, 6], 'matches', 'custom')),
  // #1586: three normally ended matches of the event the board names, against a bot (any level) or online; a win is not needed.
  definition('W15', 'V', [3], 'matches', 'event', 2),
  definition('W16', 'R', [4, 5], 'matches', 'run', 3),
  definition('W17', 'V', [2], 'wins', 'run', 3),
];

/** Version of a weekly board drawn with an event (#1586). A list with neither an event nor a run quest, daily or weekly, is version 1. */
export const QUEST_EVENT_VERSION = 2;
/** Version of a list that holds a run quest (#3100), and of no other: a client before it rejects the whole state with such a list, so only these lists carry it. */
export const QUEST_RUN_VERSION = 3;
export const isRunQuest = (typeId: QuestTypeId): boolean => questDefinition(typeId)?.restriction === 'run';
/**
 * The late-draw cutoff of W15 (#1586): a week drawn less than a day before its event quest would end (the earlier of event
 * end and week end) draws no event, so a W15 never holds three matches with almost no time left.
 */
export const QUEST_EVENT_MIN_MS = 24 * 3600_000;

/**
 * The event a weekly board drawn at `now` may name (#1586). Client and server both draw through this one function, so it is
 * the one switch for W15 draws: returning null draws version-1 boards again, while saved W15 quests still read, count and pay.
 */
export function questEventAt(now: number): QuestEventDescriptor | null {
  return weeklyEventAt(now);
}

/**
 * Whether the event of UTC week `eventWeek` can overlap the local week starting `weekKey` (both Mondays, `YYYY-MM-DD`): the
 * same week, the one before (zones east of UTC start their week on Sunday in UTC) or the one after (zones west of UTC end it
 * on Monday in UTC).
 */
export function eventFitsWeek(eventWeek: string, weekKey: string): boolean {
  const day = (key: string): number => { const [y, m, d] = key.split('-').map(Number) as [number, number, number]; return civilDay(y, m, d); };
  const diff = day(eventWeek) - day(weekKey);
  return diff === 0 || diff === -7 || diff === 7;
}

/** When a quest stops paying before its period ends: a W15 quest at the end of its event (#1586); null for every other quest. */
export function questEndsAt(q: Pick<QuestInstance, 'typeId' | 'params'>): number | null {
  if (q.typeId !== 'W15' || !q.params.eventWeek) return null;
  return eventForWeek(q.params.eventWeek)?.endsAt ?? null;
}

/** True when the quest can no longer be claimed at `now` although its period runs on (#1586). */
export function questEnded(q: Pick<QuestInstance, 'typeId' | 'params'>, now: number): boolean {
  const end = questEndsAt(q);
  return end !== null && now >= end;
}

/** Eligibility within a displayed/current period; period membership is checked by the caller. */
export function questClaimable(q: QuestInstance, now: number): boolean {
  return q.progress >= q.target && !q.receipt && !questEnded(q, now);
}

/** The gold for finishing every quest of a day (#3256) and of a week (#3320). */
export const BONUS_GOLD = { daily: 30, weekly: 200 } as const;
/**
 * The bonus of a list, claimed as a quest is: its id is that of the list's quests with the slot `Z`, its receipt is stored on the
 * list. It is claimable once every quest is finished and it has no receipt. Null for a week of the old two slots.
 */
export interface PeriodBonus { id: string; gold: number; receipt: string | undefined; claimable: boolean }
export function periodBonus(list: QuestPeriod): PeriodBonus | null {
  const first = list.quests[0];
  if (!first || (list.kind === 'weekly' && list.quests.length < WEEKLY_SLOTS.length)) return null;
  return { id: first.id.replace(/\w$/, 'Z'), gold: BONUS_GOLD[list.kind], receipt: list.bonus, claimable: !list.bonus && list.quests.every(q => q.receipt || q.progress >= q.target) };
}
/** What a list pays: each of its quests and its bonus. */
export type QuestReward = QuestInstance | PeriodBonus;
export const rewardsOf = (list: QuestPeriod): QuestReward[] => [...list.quests, periodBonus(list) ?? []].flat();
/** `questClaimable` for any reward. */
export const rewardClaimable = (r: QuestReward, now: number): boolean => 'claimable' in r ? r.claimable : questClaimable(r, now);
/** Stores the receipt of the reward `id` on the list that pays it. */
export function setReceipt(lists: readonly QuestPeriod[], id: string, receipt: string): void {
  for (const list of lists) {
    const q = list.quests.find(quest => quest.id === id);
    if (q) q.receipt = receipt;
    else if (periodBonus(list)?.id === id) list.bonus = receipt;
  }
}
export const QUEST_MODIFIERS = [
  ['gravity', 1.4],
  ['gravity', 0.7],
  ['ball', 0.7],
  ['ball', 1.6],
  ['speed', 1.5],
  ['touches', 2],
] as const;
/** Rule and value of custom quest type `id` (D13–D18, W09–W14 in `QUEST_MODIFIERS` order); undefined outside that range. */
export const customQuestModifier = (id: string): (typeof QUEST_MODIFIERS)[number] | undefined =>
  QUEST_MODIFIERS[Number(id.slice(1)) - (id.startsWith('D') ? 13 : 9)];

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
