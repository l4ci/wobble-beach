import { eventForWeek } from '@wobble/shared/protocol';
import type { QuestInstance, QuestPeriod, QuestSlot, QuestState, QuestTypeId } from '../config/quests';
import { civilDay, dayKey } from '../profile/quest-calendar';
import { DAILY_SLOTS, LEGACY_WEEKLY_SLOTS, QUEST_CATALOGUE_VERSION, eventFitsWeek, questDefinition, questTier, QUEST_MODIFIERS, WEEKLY_SLOTS } from '../profile/quest-catalogue';

const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 256;
function date(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  const day = civilDay(y, m, d);
  return y >= 1 && dayKey(day) === v ? day : null;
}
function params(q: Record<string, unknown>, key: string): boolean {
  if (!record(q.params)) return false;
  const p = q.params, id = q.typeId;
  const one = (key: string) => Object.keys(p).length === 1 && text(p[key]);
  // W15 (#1586): exactly the scheduled event of one UTC week that can overlap this local week.
  if (id === 'W15') {
    return Object.keys(p).length === 2 && typeof p.eventWeek === 'string' && typeof p.eventId === 'string'
      && eventForWeek(p.eventWeek)?.eventId === p.eventId && eventFitsWeek(p.eventWeek, key);
  }
  if (id === 'D04') return Object.keys(p).length === 1 && integer(p.botLevel) && p.botLevel <= 2;
  if (id === 'D05') return one('color');
  if (id === 'D06') return one('item');
  if (id === 'D07') return one('ball');
  const def = questDefinition(id as QuestTypeId);
  if (def?.family === 'custom') {
    const index = Number((id as string).slice(1)) - ((id as string).startsWith('D') ? 13 : 9);
    const modifier = QUEST_MODIFIERS[index];
    return !!modifier && Object.keys(p).length === 2 && p.rule === modifier[0] && p.value === modifier[1];
  }
  return Object.keys(p).length === 0;
}
/*
 * Weeks assigned before the full-week rules scaled gold and target by the days left (`scaled` is that
 * count). The shape is recognised only so that such a week can be dropped; it is never playable. The old
 * code clamped gold and target to at least 1, which never bound: the smallest catalogue target is 4 and the
 * smallest old gold 30, so gold is at least 4 and a target at least 1 for every count.
 */
const SCALED_WEEKLY_GOLD = { R: 30, V: 50 } as const;
function instance(raw: unknown, kind: QuestPeriod['kind'], key: string, slot: QuestSlot, profile: { id?: string }, version: number, scaled?: number): raw is QuestInstance {
  if (!record(raw) || typeof raw.typeId !== 'string' || !text(raw.id) || raw.slot !== slot) return false;
  const def = questDefinition(raw.typeId as QuestTypeId);
  if (!def || def.slot !== questTier(slot) || !raw.typeId.startsWith(kind === 'daily' ? 'D' : 'W')) return false;
  // A type is valid only on a board of its catalogue version or later (W15: a version-2 weekly board, never a scaled old week).
  if (def.since > version || (def.since > 1 && scaled !== undefined)) return false;
  const suffix = `:${kind}:${key}:${slot}`;
  if (!raw.id.endsWith(suffix)) return false;
  const owner = raw.id.slice(0, -suffix.length);
  if (!owner || (profile.id !== undefined && profile.id !== owner)) return false;
  profile.id = owner;
  if (!integer(raw.target) || !integer(raw.progress) || !integer(raw.gold) || raw.target === 0 || raw.progress > raw.target || !params(raw, key)) return false;
  if (raw.goalUpdated !== undefined && raw.goalUpdated !== true) return false;
  if (raw.goalUpdated && !['D08', 'W04'].includes(raw.typeId)) return false;
  if (kind === 'daily') {
    if (raw.gold !== def.gold || !def.targets.includes(raw.target)) return false;
  } else if (scaled !== undefined) {
    if (raw.gold !== Math.floor(SCALED_WEEKLY_GOLD[slot as 'R' | 'V'] * scaled / 7)) return false;
    if (raw.goalUpdated) {
      if (![2, 3].includes(raw.target)) return false;
    } else if (['W01', 'W02', 'W03'].includes(raw.typeId)) {
      if (!def.targets.includes(raw.target) || (raw.typeId === 'W01' && raw.target > scaled)) return false;
    } else if (!def.targets.some(t => Math.ceil(t * scaled / 7) === raw.target)) return false;
  } else {
    if (raw.gold !== def.gold) return false;
    if (raw.goalUpdated) {
      if (![2, 3].includes(raw.target)) return false;
    } else if (!def.targets.includes(raw.target)) return false;
    // Weekly quests carry the full-week target and gold, so W01 is bounded only by its target list and a visit
    // window of the whole week: the days left at assignment are not stored, and W01 can never pay more than its gold.
  }
  if (!Array.isArray(raw.distinct) || raw.distinct.length > raw.target || !raw.distinct.every(text) || new Set(raw.distinct).size !== raw.distinct.length) return false;
  if (raw.typeId === 'W01') {
    const monday = date(key)!;
    if (raw.distinct.length > 7 || raw.distinct.some(v => { const d = date(v); return d === null || d < monday + 7 - (scaled ?? 7) || d > monday + 6; })) return false;
    if (raw.progress !== raw.distinct.length) return false;
  } else if (raw.typeId === 'W02' || raw.typeId === 'W03') {
    if (raw.progress !== raw.distinct.length || (raw.typeId === 'W03' && raw.distinct.some(v => !['0', '1', '2'].includes(v)))) return false;
  } else if (raw.goalUpdated && raw.typeId === 'W04') {
    // W02's already counted colours survive repair, while new W04 matches add numeric progress.
    if (raw.distinct.length > raw.progress) return false;
  } else if (raw.distinct.length) return false;
  // The economy opening's receipt (#1539) closes a quest the client paid before the switch, at any server progress.
  if (raw.receipt === 'opening') return true;
  // A finished quest is paid (its receipt) or waits for its claim (none, #1408); below the target it has no other receipt.
  return raw.progress === raw.target ? raw.receipt === undefined || raw.receipt === `quest:${raw.id}` : raw.receipt === undefined;
}
/**
 * Frame of a period: kind, catalogue version, a quest list and a valid key (a Monday for a weekly one). Version 2 (#1586) is a
 * weekly board only; the daily catalogue did not change.
 */
function frame(raw: unknown, kind: QuestPeriod['kind']): raw is Record<string, unknown> & { quests: unknown[] } {
  if (!record(raw) || raw.kind !== kind || !Array.isArray(raw.quests)) return false;
  if (raw.catalogueVersion !== 1 && !(kind === 'weekly' && raw.catalogueVersion === QUEST_CATALOGUE_VERSION)) return false;
  const day = date(raw.key);
  return day !== null && (kind === 'daily' || ((day + 3) % 7 + 7) % 7 === 0);
}
/**
 * Every slot holds exactly one row that passes `instance`; `scaled` selects the old scaled weekly rules.
 * A weekly set has the five slots, or the two slots of a week assigned before #1352 (also the scaled shape).
 */
function rows(raw: Record<string, unknown> & { quests: unknown[] }, kind: QuestPeriod['kind'], profile: { id?: string }, scaled?: number): boolean {
  const layouts = kind === 'daily' ? [DAILY_SLOTS] : scaled === undefined ? [WEEKLY_SLOTS, LEGACY_WEEKLY_SLOTS] : [LEGACY_WEEKLY_SLOTS];
  const slots = layouts.find(l => l.length === raw.quests.length);
  const version = raw.catalogueVersion as number;
  // One quest per type, as every draw makes it; the event quest is the one type a later catalogue adds, so it is checked here.
  if (raw.quests.filter(q => record(q) && q.typeId === 'W15').length > 1) return false;
  return !!slots && slots.every(slot => {
    const matches = raw.quests.filter(q => record(q) && q.slot === slot);
    return matches.length === 1 && instance(matches[0], kind, raw.key as string, slot, profile, version, scaled);
  });
}
const period = (raw: unknown, kind: QuestPeriod['kind'], profile: { id?: string }): raw is QuestPeriod => frame(raw, kind) && rows(raw, kind, profile);
/** True when both weekly rows follow the old scaled formula for one shared count of days left. */
const scaledWeek = (raw: unknown, profile: { id?: string }): boolean => frame(raw, 'weekly') && [1, 2, 3, 4, 5, 6, 7].some(r => rows(raw, 'weekly', profile, r));
/**
 * Strict playable v1 view. Callers retain the original opaque payload when this returns null.
 * A weekly set in the old scaled shape (also an archived one) is dropped, not rejected: one old weekly row
 * must not reject a whole save. The stored Monday key stays and the quest list is emptied, so the next
 * activation draws a fresh full week for that same week and the key never moves backward. Any other invalid
 * weekly set rejects the save as before. An empty weekly list is accepted so the returned state re-parses.
 */
export function parseQuestState(raw: unknown): QuestState | null {
  if (!record(raw) || raw.schemaVersion !== 1 || !integer(raw.settlementSequence) || typeof raw.zone !== 'string' || /^[+-]/.test(raw.zone)) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: raw.zone }); } catch { return null; }
  const profile: { id?: string } = {};
  if (!period(raw.daily, 'daily', profile) || !Array.isArray(raw.archived) || raw.archived.length > 2) return null;
  const weekly = raw.weekly, valid = period(weekly, 'weekly', profile);
  const empty = !valid && frame(weekly, 'weekly') && weekly.quests.length === 0;
  const dropped = !valid && !empty && scaledWeek(weekly, profile);
  if (!valid && !empty && !dropped) return null;
  const weeklyKey = (weekly as QuestPeriod).key;
  const today = date(raw.daily.key)!, monday = date(weeklyKey)!;
  if (today < monday || today > monday + 6) return null;
  const kinds = new Set<string>();
  const keep: unknown[] = [];
  for (const old of raw.archived) {
    if (!record(old) || (old.kind !== 'daily' && old.kind !== 'weekly') || kinds.has(old.kind)) return null;
    const valid = period(old, old.kind, profile), scaledOld = !valid && old.kind === 'weekly' && scaledWeek(old, profile);
    if (!valid && !scaledOld) return null;
    kinds.add(old.kind);
    if ((old.key as string) >= (old.kind === 'daily' ? raw.daily.key : weeklyKey)) return null;
    if (!scaledOld) keep.push(old);
  }
  if (!dropped && keep.length === raw.archived.length) return raw as unknown as QuestState;
  return { ...raw, weekly: dropped ? { ...(weekly as QuestPeriod), quests: [] } : weekly, archived: keep } as unknown as QuestState;
}
