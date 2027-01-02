import type { WeeklyEventId, WeeklyEventNameKey } from '@wobble/shared/protocol';
import type { RuleInputs } from './rules';

export type QuestTypeId = `D${string}` | `W${string}`;
/** Gold tier of a catalogue entry: daily A, B, C; weekly R (100 gold) and V (150 gold). */
export type QuestTier = 'A' | 'B' | 'C' | 'R' | 'V';
/** Weekly slots R, S, T draw tier R and U, V draw tier V; a week saved before #1352 holds only R and V. */
export type QuestSlot = QuestTier | 'S' | 'T' | 'U';
export interface QuestInventory {
  colors: readonly string[];
  items: readonly string[];
  balls: readonly string[];
}

/**
 * The weekly event a board may name (#1586): the scheduled event at the activation's time, as `weeklyEventAt` gives it (a
 * `WeeklyEventDescriptor` is one). Its name is the menu's translation key, never stored text; `startsAt`/`endsAt` bound it.
 */
export interface QuestEventDescriptor {
  readonly weekId: string;
  readonly eventId: WeeklyEventId;
  readonly nameKey: WeeklyEventNameKey;
  readonly startsAt: number;
  readonly endsAt: number;
}
/** The event a match was admitted to: the schedule's week (its Monday in UTC) and event id. */
export interface QuestMatchEvent { weekId: string; eventId: string }

export interface QuestParams {
  color?: string;
  item?: string;
  ball?: string;
  botLevel?: number;
  rule?: 'gravity' | 'ball' | 'speed' | 'touches';
  value?: number;
  /** W15 (#1586): the event the quest names, fixed at assignment; it never moves to a later event. */
  eventWeek?: string;
  eventId?: string;
}

export interface QuestInstance {
  id: string;
  typeId: QuestTypeId;
  slot: QuestSlot;
  target: number;
  gold: number;
  progress: number;
  distinct: string[];
  params: QuestParams;
  goalUpdated?: true;
  receipt?: string;
}

export interface QuestPeriod {
  key: string;
  kind: 'daily' | 'weekly';
  /** 1: the catalogue before #1586. 2: a weekly board drawn with an event (`QuestActivation.event`), where W15 can be drawn.
   *  3: a daily or weekly list that holds a quest about the Bonus Run (#3100). */
  catalogueVersion: 1 | 2 | 3;
  quests: QuestInstance[];
  /** The receipt of the claimed bonus for all quests of the day (#3256) or of the week (#3320). */
  bonus?: string;
}

export interface QuestState {
  schemaVersion: 1;
  settlementSequence: number;
  zone: string;
  daily: QuestPeriod;
  weekly: QuestPeriod;
  archived: QuestPeriod[];
}

export interface QuestActivation {
  profileId: string;
  now: number;
  zone: string;
  inventory: QuestInventory;
  intentional?: boolean;
  inFlightInstanceIds?: readonly string[];
  /** The event at `now` (`questEventAt`). A new weekly board drawn with it is catalogue version 2; without it, version 1 as before. */
  event?: QuestEventDescriptor | null;
  /** The boards follow this device's clock alone (a guest): a later key than today's came from a wrong clock, so today's is drawn. */
  ownClock?: boolean;
}

export interface QuestLoadout {
  color: string;
  items: readonly string[];
  ball: string;
}

export interface QuestCaptureInput {
  matchId: string;
  profileId: string;
  side: 0 | 1;
  rules: RuleInputs;
  loadout: QuestLoadout;
  botLevel?: number;
  /** The weekly event the match was admitted to (bot: the selected event; online: the room's playlist; server: the ticket's). */
  event?: QuestMatchEvent;
}

export interface QuestMatchCapture extends QuestCaptureInput {
  sequence: number;
  instanceIds: string[];
}

export interface QuestMatchResult {
  /**
   * `giveup` (#2410): a local match given up. Only the points (finished sets and `open`), the sets won and the touches and smashes
   * count; every other goal, play, win, colour and bot level included, gets nothing, and `winner` is not read.
   */
  endKind: 'normal' | 'afk' | 'forfeit' | 'abandoned' | 'giveup';
  replay?: boolean;
  setScores: readonly (readonly [
    number,
    number
  ])[];
  /** The running set of a give-up, 0-0 during a set break (the finished set is in `setScores`); never counts as a won set. */
  open?: readonly [number, number];
  winner: 0 | 1;
  touches: readonly [
    number,
    number
  ];
  smashes: readonly [
    number,
    number
  ];
}

export interface QuestReduction {
  state: QuestState;
  gold: number;
}
