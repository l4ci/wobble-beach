// Runtime-built text keys, one builder per family. `t()` shows an unknown key raw, so every family lists the values
// its call sites pass; tests/unit/i18n/dynamic-keys.test.ts proves each key exists in every language.
import { CONNECT_FAILURE_REASONS, MOVE_NUMBER_NAMES } from '@wobble/shared/protocol';
import type { AdminStats } from '@wobble/shared';
import { VISIT_MODES, type VisitMode } from '@wobble/shared';
import { textKey, type TextKey } from '../i18n';
import { RARITIES, type Rarity } from '../data/rarity';
import { SEASON_IDS, type SeasonId } from '../config/sky';
import { ITEMS, ITEM_SLOT_ORDER } from '../data/items';
import { BALL_IDS, type BallId } from '../data/balls';
import { COSMETIC_SETS, SET_CATEGORIES, type SetCategory } from '../data/cosmetic-sets';
import { DIFF } from '../config/difficulty';
import { CUSTOM_CHOICES } from '../config/rules';
import type { MoveNumber } from '../config/moves';
import type { TurnRefusal } from '../config/online-view';
import type { FxFlags } from '../config/types';
import type { QuestParams, QuestTypeId } from '../config/quests';
import { QUEST_CATALOGUE, QUEST_MODIFIERS, questDefinition } from '../profile/quest-catalogue';
import { categoryOfSlot, type CosmeticCategory } from '../profile/categories';

export const rarityKey = (r: Rarity): TextKey => `rarity.${r}`;
export const seasonKey = (s: SeasonId): TextKey => `screens.shop.season.${s}`;
export const seasonNameKey = (s: SeasonId): TextKey => `screens.shop.seasonName.${s}`;
export const inventoryCategoryKey = (c: CosmeticCategory): TextKey => `screens.inv.cat.${c}`;
/** Wardrobe tile name of a head shape. */
export const headShapeKey = (p: 'bumps' | 'plain'): TextKey => `screens.part.${p}`;
/** Open: part and variant ids come from saves too; callers fall back to the id when `t` returns the key. */
export const itemPartKey = (part: string): TextKey => textKey(`screens.item.${part}`);
export const variantKey = (variant: string): TextKey => textKey(`screens.variant.${variant}`);
type BallSlug<T> = T extends `ball:${infer S}` ? S : never;
/** Name of a ball, keyed by its id (`ball:snowball` → `ball.snowball`); typed, so a ball without a name fails typecheck. */
export const ballKey = (id: BallId): `ball.${BallSlug<BallId>}` => `ball.${id.slice('ball:'.length) as BallSlug<BallId>}`;
/** Name of a cosmetic set (#1282). */
export const cosmeticSetKey = (id: string): TextKey => textKey(`screens.cosmeticSet.${id}`);
/** Name of a set category (#1734). */
export const setCategoryKey = (category: SetCategory): TextKey => textKey(`screens.setCategory.${category}`);
/** Bot level index into `DIFF`. */
export const diffKey = (level: number): TextKey => textKey(`menu.diff.${level}`);
/** Index into `CUSTOM_CHOICES.speed`. */
export const setupSpeedKey = (index: number): TextKey => textKey(`menu.setup.speed.${index}`);

/** Choice slugs of the modifiers #1691 to #1693 and #1698, in the order of `CUSTOM_CHOICES.net`, `.bounce`, `.blob` and `.jump`. */
const MODIFIER_SLUGS = { net: ['normal', 'low', 'high'], bounce: ['normal', 'heavy', 'bouncy'], wobble: ['normal', 'small', 'giant'], jump: ['normal', 'low', 'moon'] } as const;
export type ModifierRow = keyof typeof MODIFIER_SLUGS;
/** Choice labels of one modifier row, in choice order. */
export const modifierKeys = (row: ModifierRow): TextKey[] => MODIFIER_SLUGS[row].map(slug => textKey(`menu.setup.${row}.${slug}`));

/** Effect switches in settings order. */
export const FX_FLAG_ORDER = ['gimmicks', 'clouds', 'sun', 'sea', 'shadows', 'particles', 'fps', 'screenShake'] as const satisfies readonly (keyof FxFlags)[];
export const fxFlagKey = (k: keyof FxFlags): TextKey => `screens.settings.fx.${k}`;

/** Admin figure rows per group, in display order. */
export const ADMIN_FIELDS = {
  accounts: ['total', 'new7Days', 'new30Days', 'unknownCreatedAt'],
  devices: ['guests', 'new7Days', 'new30Days'],
  storage: ['databaseBytes', 'documents', 'documentBytes', 'tombstones', 'accountDocuments', 'accountDocumentBytes'],
} as const satisfies { [G in 'accounts' | 'devices' | 'storage']: readonly (keyof AdminStats[G])[] };
export type AdminGroup = keyof typeof ADMIN_FIELDS;
export const adminFieldKey = (group: AdminGroup, field: string): TextKey => textKey(`admin.${group}.${field}`);
/** What the relays do, in the Connections tab of the admin screen (#3007): the relay in use, then what Cloudflare's does. */
export const RELAY_STATES = ['cloudflare-ok', 'cloudflare-starting', 'cloudflare-failing', 'cloudflare-no-key', 'cloudflare-used-up', 'own-starting', 'own-failing', 'own-no-key', 'own-used-up', 'own', 'none'] as const;
export type RelayStateName = typeof RELAY_STATES[number];
export const relayStateKey = (s: RelayStateName): TextKey => `admin.connections.state.${s}`;
/** `other`: a reason of a newer server, which this page does not know. */
const CONNECT_REASON_IDS = [...CONNECT_FAILURE_REASONS, 'other'] as const;
export const connectReason = (r: string): typeof CONNECT_REASON_IDS[number] => CONNECT_FAILURE_REASONS.find(known => known === r) ?? 'other';
export const connectFailureKey = (r: typeof CONNECT_REASON_IDS[number]): TextKey => `admin.connections.reason.${r}`;
/** Names in the Playtest tab of the admin screen (#2982): moves, controls, matches and the two choices. */
export const ADMIN_PLAYTEST_NAMES = ['controls', 'match', 'all', 'keyboard', 'touch', 'gamepad', 'bot', 'online', 'crouch', 'spike', 'dive'] as const;
export type AdminPlaytestName = typeof ADMIN_PLAYTEST_NAMES[number];
export const adminPlaytestKey = (n: AdminPlaytestName): TextKey => `admin.playtest.${n}`;
export const adminNumberKey = (n: MoveNumber): TextKey => `admin.numbers.${n}`;
export const visitModeKey = (m: VisitMode): TextKey => `admin.tracking.${m}`;

/** Account status lines that have a title and a `.hint` line. */
const ACCOUNT_STATUS_IDS = [
  'sent', 'email', 'error', 'save-choice-pending', 'unsent-changes', 'invalid-link', 'wrong-browser', 'wrong-code', 'code-locked', 'code-expired',
  'rate-limited', 'unavailable', 'cloud-deleted', 'pending', 'conflict', 'device-bound', 'disabled', 'paused',
  'saveError', 'saveRateLimited', 'local-error', 'synced',
] as const;
export type AccountStatusId = typeof ACCOUNT_STATUS_IDS[number];
export const accountStatusKey = (s: AccountStatusId): TextKey => `account.status.${s}`;
export const accountStatusHintKey = (s: AccountStatusId): TextKey => `account.status.${s}.hint`;

/** Start buttons of the weekly event popup (`#weekly-event-<action>`). */
export const EVENT_ACTIONS = ['bot', 'quick', 'host', 'retry'] as const;
export const eventActionKey = (a: typeof EVENT_ACTIONS[number]): TextKey => `event.${a}`;

export const questGoalKey = (id: QuestTypeId): TextKey => textKey(`quests.goal.${id}`);
/** Quests that share one help sentence; every other ordinary quest has its own `quests.help.<id>`. */
const SHARED_QUEST_HELP: Partial<Record<QuestTypeId, string>> = {
  D02: 'points', W07: 'points', D03: 'touches', D09: 'wins', W06: 'wins', D10: 'sets', W08: 'sets', D11: 'smashes',
};
export const questHelpKey = (id: QuestTypeId): TextKey =>
  textKey(`quests.help.${questDefinition(id)?.restriction === 'custom' ? 'custom' : SHARED_QUEST_HELP[id] ?? id}`);
type QuestModifier = 'jupiter' | 'moon' | 'small' | 'huge' | 'speed' | 'touches';
/** The custom rule a quest asks for, as a word. */
export const questModifier = (p: Pick<QuestParams, 'rule' | 'value'>): QuestModifier =>
  p.rule === 'gravity' ? p.value === 1.4 ? 'jupiter' : 'moon' : p.rule === 'ball' ? p.value === .7 ? 'small' : 'huge' : p.rule === 'speed' ? 'speed' : 'touches';
export const questModifierKey = (m: QuestModifier): TextKey => `quests.modifier.${m}`;

/** Item parts without an item name; `itemLabel` falls back to the id. Remove an entry when its copy lands. */
const ITEM_NAME_PENDING: ReadonlySet<string> = new Set(['bumps']);

export interface TextKeyFamily { readonly name: string; keys(): readonly (readonly [value: string, key: TextKey])[] }
const family = <V extends string | number>(name: string, values: () => readonly V[], key: (v: V) => TextKey): TextKeyFamily =>
  ({ name, keys: () => values().map(v => [String(v), key(v)] as const) });
const unique = <V>(vs: readonly V[]): V[] => [...new Set(vs)];

/**
 * Every family with the values its call sites pass. Keep these data reads independent of drawing modules.
 * Only tests read it; marked pure, so the build drops it from the first load (#2947).
 */
export const TEXT_KEY_FAMILIES: readonly TextKeyFamily[] = /* @__PURE__ */ (() => [
  family('rarity', () => Object.keys(RARITIES) as Rarity[], rarityKey),
  family('season', () => SEASON_IDS, seasonKey),
  family('cosmeticSet', () => COSMETIC_SETS.map(s => s.id), cosmeticSetKey),
  family('setCategory', () => SET_CATEGORIES, setCategoryKey),
  family('inventoryCategory', () => unique(['color', 'ball', ...ITEM_SLOT_ORDER.map(categoryOfSlot)] as const), inventoryCategoryKey),
  family('headShape', () => ['bumps', 'plain'] as const, headShapeKey),
  // `bumps` (the free default head shape) has no item name yet and shows its id in `itemLabel`; copy is a follow-up of #1251.
  family('itemPart', () => unique(ITEMS.map(i => i.part)).filter(p => !ITEM_NAME_PENDING.has(p)), itemPartKey),
  family('variant', () => unique(ITEMS.flatMap(i => i.id.split(':')[1] ?? [])), variantKey),
  family('ball', () => BALL_IDS, ballKey),
  family('diff', () => DIFF.map((_d, i) => i), diffKey),
  family('setupSpeed', () => CUSTOM_CHOICES.speed.map((_s, i) => i), setupSpeedKey),
  ...(['net', 'bounce', 'wobble', 'jump'] as const).map(row => family(`modifier.${row}`, () => [0, 1, 2], i => modifierKeys(row)[i])),
  family('fxFlag', () => FX_FLAG_ORDER, fxFlagKey),
  ...(Object.keys(ADMIN_FIELDS) as AdminGroup[]).map(g => family(`admin.${g}`, () => ADMIN_FIELDS[g], f => adminFieldKey(g, f))),
  family('relayState', () => RELAY_STATES, relayStateKey),
  family('connectFailure', () => CONNECT_REASON_IDS, connectFailureKey),
  family('adminPlaytest', () => ADMIN_PLAYTEST_NAMES, adminPlaytestKey),
  family('adminNumber', () => MOVE_NUMBER_NAMES, adminNumberKey),
  family('visitMode', () => VISIT_MODES, visitModeKey),
  family('accountStatus', () => ACCOUNT_STATUS_IDS, accountStatusKey),
  family('accountStatusHint', () => ACCOUNT_STATUS_IDS, accountStatusHintKey),
  family('eventAction', () => EVENT_ACTIONS, eventActionKey),
  family('questGoal', () => QUEST_CATALOGUE.map(q => q.id), questGoalKey),
  family('questHelp', () => QUEST_CATALOGUE.map(q => q.id), questHelpKey),
  family('questModifier', () => unique(QUEST_MODIFIERS.map(([rule, value]) => questModifier({ rule, value }))), questModifierKey),
])();

/** "Relay full" only when it is; otherwise the relay has no place for this network. */
export const turnRefusalKey = (reason: TurnRefusal): TextKey => reason === 'global' ? 'online.turn.unavailable' : 'online.turn.limited';
