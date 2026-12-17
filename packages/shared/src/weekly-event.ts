import { isObj } from './protocol/check';
import { CUSTOM_CHOICES, CUSTOM_FIELD_DEFAULTS, type CustomField } from './custom-rules';

export type WeeklyEventId = 'jupiter' | 'moon' | 'mini' | 'moon-huge' | 'slow-mini' | 'slow-jupiter';
export type WeeklyEventNameKey = `event.name.${WeeklyEventId}`;

/**
 * The catalogue version events are scheduled under. Published versions are immutable (docs/online.md). Version 1 was released
 * with Moon at gravity 0.55; it is no longer in the code and an identity of version 1 is not valid. Version 2 plays Moon and the
 * large Moon ball at 0.7 (#2492); the week calculation did not change.
 */
export const EVENT_CATALOGUE_VERSION = 2;

export interface EventPlaylist {
  readonly kind: 'event';
  readonly catalogVersion: typeof EVENT_CATALOGUE_VERSION;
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

const WEEK_MS = 604800000;
const EPOCH_MS = 1767571200000; // Monday 2026-01-05 00:00:00 UTC.

/** Keep array bounds explicit even if a future catalogue change breaks an index invariant. */
function presetAt(entries: readonly WeeklyEventPreset[], index: number): WeeklyEventPreset {
  const entry = Number.isInteger(index) ? entries[index] : undefined;
  if (entry === undefined) throw new RangeError('Invalid weekly event catalogue index');
  return entry;
}

/**
 * Frozen algorithm, unchanged since catalogue version 1: signed blocks of six weeks relative to EPOCH_MS; uint32
 * seed = imul(block, 0x9e3779b1) XOR 0x57424531; xorshift32 (13,17,5) supplies
 * each descending Fisher-Yates index via unsigned remainder. It never uses the
 * simulation RNG. Negative blocks use the same defined uint32 arithmetic.
 */
function rawBlock(block: number): WeeklyEventPreset[] {
  let state = (Math.imul(block, 0x9e3779b1) ^ 0x57424531) >>> 0;
  const entries = [...EVENT_PRESETS];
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

function descriptor(startsAt: number, weekId: string): WeeklyEventDescriptor {
  const week = Math.floor((startsAt - EPOCH_MS) / WEEK_MS);
  const block = Math.floor(week / EVENT_PRESETS.length);
  const entries = rawBlock(block);
  // A first/second swap preserves the last entry, so the previous RAW block
  // suffices even when that block itself needed correction. No history walk.
  if (presetAt(entries, 0).eventId === presetAt(rawBlock(block - 1), EVENT_PRESETS.length - 1).eventId) {
    [entries[0], entries[1]] = [presetAt(entries, 1), presetAt(entries, 0)];
  }
  const selected = presetAt(entries, week - block * EVENT_PRESETS.length);
  return Object.freeze({
    kind: 'event', catalogVersion: EVENT_CATALOGUE_VERSION, weekId, ...selected,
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
  if (!isObj(value) || value.kind !== 'event' || value.catalogVersion !== EVENT_CATALOGUE_VERSION || typeof value.weekId !== 'string') return false;
  const event = eventForWeek(value.weekId);
  return event !== null && event.eventId === value.eventId;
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
