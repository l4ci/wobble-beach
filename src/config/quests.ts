import type { CustomRules, RuleInputs } from './rules';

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

/** Reserved for #1041; never enables an event draw in this catalogue. */
export interface QuestEventDescriptor {
  readonly id: string;
  readonly periodKey: string;
  readonly name: string;
  readonly rules: Readonly<CustomRules>;
  readonly expiresAt: number;
  readonly offlineBot: boolean;
}

export interface QuestParams {
  color?: string;
  item?: string;
  ball?: string;
  botLevel?: number;
  rule?: 'gravity' | 'ball' | 'speed' | 'touches';
  value?: number;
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
  catalogueVersion: 1;
  quests: QuestInstance[];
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
}

export interface QuestMatchCapture extends QuestCaptureInput {
  sequence: number;
  instanceIds: string[];
}

export interface QuestMatchResult {
  endKind: 'normal' | 'afk' | 'forfeit' | 'abandoned';
  replay?: boolean;
  setScores: readonly (readonly [
    number,
    number
  ])[];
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
