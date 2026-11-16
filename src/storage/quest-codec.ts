import type { QuestInstance, QuestPeriod, QuestState, QuestTypeId } from '../config/quests';
import { civilDay, dayKey } from '../profile/quest-calendar';
import { questDefinition, QUEST_MODIFIERS } from '../profile/quest-catalogue';

const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 256;
function date(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  const day = civilDay(y, m, d);
  return y >= 1 && dayKey(day) === v ? day : null;
}
function params(q: Record<string, unknown>): boolean {
  if (!record(q.params)) return false;
  const p = q.params, id = q.typeId;
  const one = (key: string) => Object.keys(p).length === 1 && text(p[key]);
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
function instance(raw: unknown, kind: QuestPeriod['kind'], key: string, slot: string, profile: { id?: string }): raw is QuestInstance {
  if (!record(raw) || typeof raw.typeId !== 'string' || !text(raw.id) || raw.slot !== slot) return false;
  const def = questDefinition(raw.typeId as QuestTypeId);
  if (!def || def.slot !== slot || !raw.typeId.startsWith(kind === 'daily' ? 'D' : 'W')) return false;
  const suffix = `:${kind}:${key}:${slot}`;
  if (!raw.id.endsWith(suffix)) return false;
  const owner = raw.id.slice(0, -suffix.length);
  if (!owner || (profile.id !== undefined && profile.id !== owner)) return false;
  profile.id = owner;
  if (!integer(raw.target) || !integer(raw.progress) || !integer(raw.gold) || raw.target === 0 || raw.progress > raw.target || !params(raw)) return false;
  if (raw.goalUpdated !== undefined && raw.goalUpdated !== true) return false;
  if (raw.goalUpdated && !['D08', 'W04'].includes(raw.typeId)) return false;
  if (kind === 'daily') {
    if (raw.gold !== def.gold || !def.targets.includes(raw.target)) return false;
  } else {
    if (raw.gold !== def.gold) return false;
    if (raw.goalUpdated) {
      if (![2, 3].includes(raw.target)) return false;
    } else if (!def.targets.includes(raw.target)) return false;
    // Weekly quests always carry the full-week target and gold, so W01 is bounded only by its target list and
    // a visit window of the whole week: the days left at assignment are not stored, and W01 can never pay more
    // than its gold.
  }
  if (!Array.isArray(raw.distinct) || raw.distinct.length > raw.target || !raw.distinct.every(text) || new Set(raw.distinct).size !== raw.distinct.length) return false;
  if (raw.typeId === 'W01') {
    const monday = date(key)!;
    if (raw.distinct.length > 7 || raw.distinct.some(v => { const d = date(v); return d === null || d < monday || d > monday + 6; })) return false;
    if (raw.progress !== raw.distinct.length) return false;
  } else if (raw.typeId === 'W02' || raw.typeId === 'W03') {
    if (raw.progress !== raw.distinct.length || (raw.typeId === 'W03' && raw.distinct.some(v => !['0', '1', '2'].includes(v)))) return false;
  } else if (raw.goalUpdated && raw.typeId === 'W04') {
    // W02's already counted colours survive repair, while new W04 matches add numeric progress.
    if (raw.distinct.length > raw.progress) return false;
  } else if (raw.distinct.length) return false;
  return raw.progress === raw.target ? raw.receipt === `quest:${raw.id}` : raw.receipt === undefined;
}
function period(raw: unknown, kind: QuestPeriod['kind'], profile: { id?: string }): raw is QuestPeriod {
  if (!record(raw) || raw.kind !== kind || raw.catalogueVersion !== 1 || !Array.isArray(raw.quests)) return false;
  const day = date(raw.key);
  if (day === null || (kind === 'weekly' && ((day + 3) % 7 + 7) % 7 !== 0)) return false;
  const slots = kind === 'daily' ? ['A', 'B', 'C'] : ['R', 'V'];
  if (raw.quests.length !== slots.length) return false;
  return slots.every(slot => {
    const matches = (raw.quests as unknown[]).filter(q => record(q) && q.slot === slot);
    return matches.length === 1 && instance(matches[0], kind, raw.key as string, slot, profile);
  });
}
/** A weekly period with a valid Monday key and the right frame, whatever its quests hold. */
function weeklyFrame(raw: unknown): raw is QuestPeriod {
  const day = record(raw) ? date(raw.key) : null;
  return record(raw) && raw.kind === 'weekly' && raw.catalogueVersion === 1 && Array.isArray(raw.quests) && day !== null && ((day + 3) % 7 + 7) % 7 === 0;
}
/** Replaces a dropped weekly period. Year 1 starts on a Monday and precedes every real week, so the next activation always draws a fresh week. */
const DROPPED_WEEK = '0001-01-01';
/**
 * Strict playable v1 view. Callers retain the original opaque payload when this returns null.
 * A weekly period that is not a valid full-week set (the old scaled shape, also an archived one) is dropped,
 * not rejected: one old weekly row must not reject a whole save. The running week is replaced at the next
 * activation and nothing else in the save changes.
 */
export function parseQuestState(raw: unknown): QuestState | null {
  if (!record(raw) || raw.schemaVersion !== 1 || !integer(raw.settlementSequence) || typeof raw.zone !== 'string' || /^[+-]/.test(raw.zone)) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: raw.zone }); } catch { return null; }
  const profile: { id?: string } = {};
  if (!period(raw.daily, 'daily', profile) || !Array.isArray(raw.archived) || raw.archived.length > 2) return null;
  const droppedWeekly = !period(raw.weekly, 'weekly', profile);
  if (droppedWeekly && !weeklyFrame(raw.weekly)) return null;
  const weeklyKey = (raw.weekly as QuestPeriod).key;
  const today = date(raw.daily.key)!, monday = date(weeklyKey)!;
  if (today < monday || today > monday + 6) return null;
  const kinds = new Set<string>();
  const keep: unknown[] = [];
  for (const old of raw.archived) {
    if (!record(old) || (old.kind !== 'daily' && old.kind !== 'weekly') || kinds.has(old.kind)) return null;
    const dropped = old.kind === 'weekly' && !period(old, old.kind, profile);
    if (dropped ? !weeklyFrame(old) : !period(old, old.kind, profile)) return null;
    kinds.add(old.kind);
    if ((old.key as string) >= (old.kind === 'daily' ? raw.daily.key : weeklyKey)) return null;
    if (!dropped) keep.push(old);
  }
  if (!droppedWeekly && keep.length === raw.archived.length) return raw as unknown as QuestState;
  const weekly = droppedWeekly ? { kind: 'weekly', key: DROPPED_WEEK, catalogueVersion: 1, quests: [] } : raw.weekly;
  return { ...raw, weekly, archived: keep } as unknown as QuestState;
}
