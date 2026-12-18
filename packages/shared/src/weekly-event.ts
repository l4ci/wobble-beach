import { isObj } from './protocol/check';
import { CUSTOM_CHOICES, CUSTOM_FIELD_DEFAULTS, type CustomField } from './custom-rules';

export type WeeklyEventId = 'jupiter' | 'moon' | 'mini' | 'moon-huge' | 'slow-mini' | 'slow-jupiter'
  | 'heat-up' | 'blitz' | 'giants' | 'ants' | 'trampoline' | 'moon-wall' | 'smash-court' | 'rubber-ball';
export type WeeklyEventNameKey = `event.name.${WeeklyEventId}`;

/**
 * The catalogue versions events are scheduled under. Published versions are immutable (docs/online.md). Version 1 was released
 * with Moon at gravity 0.55; it is no longer in the code and an identity of version 1 is not valid. Version 2 plays Moon and the
 * large Moon ball at 0.7 (#2492): six presets in blocks of six weeks, for every week before `EVENT_SWITCH_MS`. Version 3 (#2441)
 * draws from fourteen presets in blocks of fourteen weeks, for every week from `EVENT_SWITCH_MS` on. A week has exactly one
 * version; an identity names a week only with that version.
 */
export const EVENT_CATALOGUE_VERSION = 2;
export const EVENT_CATALOGUE_VERSION_3 = 3;
export type EventCatalogueVersion = typeof EVENT_CATALOGUE_VERSION | typeof EVENT_CATALOGUE_VERSION_3;

/**
 * The first moment of version 3: Monday 2026-12-28 00:00:00 UTC. A build that holds a new switch must be live before that
 * Monday, otherwise the event changes in the middle of a week (docs/release.md). Moving it later is this one line.
 */
export const EVENT_SWITCH_MS = Date.UTC(2026, 11, 28);

export interface EventPlaylist {
  readonly kind: 'event';
  readonly catalogVersion: EventCatalogueVersion;
  readonly weekId: string;
  readonly eventId: WeeklyEventId;
}

/** Complete curated rules; these deliberately introduce no new gameplay choice: a few fields are held at one value. */
export type WeeklyEventRules = { readonly on: true; readonly speed: 0.75 | 1; readonly sets: 1; readonly points: 15; readonly deuce: true; readonly touches: 3 }
  & { readonly [K in Exclude<CustomField, 'speed' | 'sets' | 'points' | 'deuce' | 'touches'>]: (typeof CUSTOM_CHOICES)[K][number] };

export interface WeeklyEventDescriptor extends EventPlaylist {
  readonly nameKey: WeeklyEventNameKey;
  readonly startsAt: number;
  readonly endsAt: number;
  readonly rules: WeeklyEventRules;
  readonly offlineBotAvailable: true;
}

export interface WeeklyEventPreset {
  readonly eventId: WeeklyEventId;
  readonly nameKey: WeeklyEventNameKey;
  readonly rules: WeeklyEventRules;
}

const BASE_RULES: WeeklyEventRules = Object.freeze({ on: true, ...CUSTOM_FIELD_DEFAULTS });

function preset(eventId: WeeklyEventId, overrides: Partial<WeeklyEventRules>): WeeklyEventPreset {
  const nameKey: WeeklyEventNameKey = `event.name.${eventId}`;
  return Object.freeze({ eventId, nameKey, rules: Object.freeze({ ...BASE_RULES, ...overrides }) });
}

/** Catalogue order is part of the schedule, not a presentation sort order. */
export const EVENT_PRESETS: readonly WeeklyEventPreset[] = Object.freeze([
  preset('jupiter', { gravity: 1.4 }),
  preset('moon', { gravity: 0.7 }),
  preset('mini', { ball: 0.7 }),
  preset('moon-huge', { gravity: 0.7, ball: 1.6 }),
  preset('slow-mini', { speed: 0.75, ball: 0.7 }),
  preset('slow-jupiter', { speed: 0.75, gravity: 1.4 }),
]);

/**
 * The eight modes of version 3 (#2441). Every value is a Custom menu choice; all other rules stay at the event defaults. Moon wall
 * plays the Moon gravity: 0.55 is retired (#2492).
 */
const NEW_PRESETS: readonly WeeklyEventPreset[] = [
  preset('heat-up', { speedup: true }),
  preset('blitz', { time: 60, catchup: true }),
  preset('giants', { blob: 1.35, net: 1.3 }),
  preset('ants', { blob: 0.75, net: 0.7 }),
  preset('trampoline', { bounce: 1.2, jump: 1.25 }),
  preset('moon-wall', { gravity: 0.7, net: 1.3 }),
  preset('smash-court', { net: 0.7, speedup: true }),
  preset('rubber-ball', { ball: 0.7, bounce: 1.2 }),
];

/** Catalogue order of version 3 is part of the schedule: the six of version 2, then the eight new modes. */
export const EVENT_PRESETS_V3: readonly WeeklyEventPreset[] = Object.freeze([...EVENT_PRESETS, ...NEW_PRESETS]);

const WEEK_MS = 604800000;
const EPOCH_MS = 1767571200000; // Monday 2026-01-05 00:00:00 UTC.

/** Keep array bounds explicit even if a future catalogue change breaks an index invariant. */
function presetAt(entries: readonly WeeklyEventPreset[], index: number): WeeklyEventPreset {
  const entry = Number.isInteger(index) ? entries[index] : undefined;
  if (entry === undefined) throw new RangeError('Invalid weekly event catalogue index');
  return entry;
}

/**
 * Frozen algorithm of catalogue versions 1 and 2: signed blocks of six weeks relative to EPOCH_MS; uint32
 * seed = imul(block, 0x9e3779b1) XOR 0x57424531; xorshift32 (13,17,5) supplies
 * each descending Fisher-Yates index via unsigned remainder. It never uses the
 * simulation RNG. Negative blocks use the same defined uint32 arithmetic.
 */
function shuffled(catalogue: readonly WeeklyEventPreset[], block: number, seed: number): WeeklyEventPreset[] {
  let state = (Math.imul(block, 0x9e3779b1) ^ seed) >>> 0;
  const entries = [...catalogue];
  for (let i = entries.length - 1; i > 0; i--) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    const j = state % (i + 1);
    [entries[i], entries[j]] = [presetAt(entries, j), presetAt(entries, i)];
  }
  return entries;
}

const rawBlock = (block: number): WeeklyEventPreset[] => shuffled(EVENT_PRESETS, block, 0x57424531);
const rawBlockV3 = (block: number): WeeklyEventPreset[] => shuffled(EVENT_PRESETS_V3, block, 0x57424533);

const SWITCH_WEEK = (EVENT_SWITCH_MS - EPOCH_MS) / WEEK_MS;
const isNewMode = (entry: WeeklyEventPreset): boolean => NEW_PRESETS.some(p => p.eventId === entry.eventId);

/** Version 2: blocks of six weeks counted from the epoch, frozen. */
function selectV2(week: number): WeeklyEventPreset {
  const block = Math.floor(week / EVENT_PRESETS.length);
  const entries = rawBlock(block);
  // A first/second swap preserves the last entry, so the previous RAW block
  // suffices even when that block itself needed correction. No history walk.
  if (presetAt(entries, 0).eventId === presetAt(rawBlock(block - 1), EVENT_PRESETS.length - 1).eventId) {
    [entries[0], entries[1]] = [presetAt(entries, 1), presetAt(entries, 0)];
  }
  return presetAt(entries, week - block * EVENT_PRESETS.length);
}

/**
 * Version 3: blocks of fourteen weeks counted from the switch week, the same shuffle with its own seed. Both corrections keep the
 * last entry of a block, so the previous RAW block suffices. Block 0: the week before the switch shows an old mode, so the first
 * entry must be a new one; an old first entry trades places with the first new mode among entries 1 to 12 (never the last entry).
 * Later blocks: a first entry equal to the last of the raw block before swaps with the second.
 */
function selectV3(week: number): WeeklyEventPreset {
  const size = EVENT_PRESETS_V3.length;
  const block = Math.floor((week - SWITCH_WEEK) / size);
  const entries = rawBlockV3(block);
  if (block === 0) {
    if (!isNewMode(presetAt(entries, 0))) {
      const partner = entries.findIndex((entry, i) => i >= 1 && i < size - 1 && isNewMode(entry));
      [entries[0], entries[partner]] = [presetAt(entries, partner), presetAt(entries, 0)];
    }
  } else if (presetAt(entries, 0).eventId === presetAt(rawBlockV3(block - 1), size - 1).eventId) {
    [entries[0], entries[1]] = [presetAt(entries, 1), presetAt(entries, 0)];
  }
  return presetAt(entries, week - SWITCH_WEEK - block * size);
}

function descriptor(startsAt: number, weekId: string): WeeklyEventDescriptor {
  const week = Math.floor((startsAt - EPOCH_MS) / WEEK_MS);
  const v3 = startsAt >= EVENT_SWITCH_MS;
  const selected = v3 ? selectV3(week) : selectV2(week);
  return Object.freeze({
    kind: 'event', catalogVersion: v3 ? EVENT_CATALOGUE_VERSION_3 : EVENT_CATALOGUE_VERSION, weekId, ...selected,
    startsAt, endsAt: startsAt + WEEK_MS, offlineBotAvailable: true,
  });
}

/** Timestamp in, immutable snapshot out. No clock reads; intervals are [start,end). */
export function weeklyEventAt(nowMs: number): WeeklyEventDescriptor {
  if (!Number.isFinite(nowMs)) throw new RangeError('Invalid weekly event timestamp');
  const startsAt = EPOCH_MS + Math.floor((nowMs - EPOCH_MS) / WEEK_MS) * WEEK_MS;
  const date = new Date(startsAt);
  if (!Number.isFinite(date.getTime())) throw new RangeError('Invalid weekly event timestamp');
  const weekId = date.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekId)) throw new RangeError('Weekly event year must have four digits');
  return descriptor(startsAt, weekId);
}

/** Canonical Monday UTC identity. Historical/future weeks are allowed, not admitted here. */
export function eventForWeek(weekId: string): WeeklyEventDescriptor | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekId)) return null;
  const startsAt = Date.parse(`${weekId}T00:00:00.000Z`);
  if (!Number.isFinite(startsAt) || (startsAt - EPOCH_MS) % WEEK_MS !== 0) return null;
  if (new Date(startsAt).toISOString().slice(0, 10) !== weekId) return null;
  return descriptor(startsAt, weekId);
}

/** Validates scheduled identity; online admission separately checks server time. */
export function isEventPlaylist(value: unknown): value is EventPlaylist {
  if (!isObj(value) || value.kind !== 'event' || typeof value.weekId !== 'string') return false;
  const event = eventForWeek(value.weekId);
  return event !== null && event.catalogVersion === value.catalogVersion && event.eventId === value.eventId;
}

export function sameEventPlaylist(a: unknown, b: unknown): boolean {
  return isEventPlaylist(a) && isEventPlaylist(b)
    && a.catalogVersion === b.catalogVersion && a.weekId === b.weekId && a.eventId === b.eventId;
}

export interface EventRulePredicate {
  readonly property: 'speed' | 'gravity' | 'ball' | 'net' | 'bounce' | 'blob' | 'golden' | 'time' | 'catchup' | 'speedup' | 'jump';
  readonly value: number | boolean;
}

/** Stable order; excludes the Custom toggle and unchanged format/contact settings. */
export function eventRulePredicates(event: WeeklyEventDescriptor): readonly EventRulePredicate[] {
  return Object.freeze((['speed', 'gravity', 'ball', 'net', 'bounce', 'blob', 'golden', 'time', 'catchup', 'speedup', 'jump'] as const)
    .filter(property => event.rules[property] !== BASE_RULES[property])
    .map(property => Object.freeze({ property, value: event.rules[property] })));
}

/** Full wire descriptors must carry exactly the scheduled rules and metadata. */
export function isWeeklyEventDescriptor(value: unknown): value is WeeklyEventDescriptor {
  if (!isEventPlaylist(value) || !isObj(value)) return false;
  const canonical = eventForWeek(value.weekId)!;
  if (value.nameKey !== canonical.nameKey || value.startsAt !== canonical.startsAt
    || value.endsAt !== canonical.endsAt || value.offlineBotAvailable !== true || !isObj(value.rules)) return false;
  return Object.entries(canonical.rules).every(([key, expected]) => (value.rules as Record<string, unknown>)[key] === expected);
}

/** UTC weekday numbers (Sunday = 0), shared by the notice and both settlement paths. */
export const WEEKEND_BONUS_DAYS: readonly number[] = Object.freeze([6, 0]);
export const WEEKEND_BONUS_FACTOR = 2;
const DAY_MS = WEEK_MS / 7;

/** A pure UTC schedule. Active intervals include Saturday 00:00 and exclude Monday 00:00. */
export function weekendBonusAt(nowMs: number): { factor: number; endsAt: number | null } {
  if (!Number.isFinite(nowMs) || !Number.isFinite(new Date(nowMs).getTime())) throw new RangeError('Invalid weekend bonus timestamp');
  const day = Math.floor(nowMs / DAY_MS);
  const weekday = ((day + 4) % 7 + 7) % 7;
  if (!WEEKEND_BONUS_DAYS.includes(weekday)) return { factor: 1, endsAt: null };
  let end = day + 1;
  while (WEEKEND_BONUS_DAYS.includes(((end + 4) % 7 + 7) % 7)) end++;
  return { factor: WEEKEND_BONUS_FACTOR, endsAt: end * DAY_MS };
}
