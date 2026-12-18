import { describe, expect, it } from 'vitest';
import { EVENT_PRESETS_V3, EVENT_SWITCH_MS, eventForWeek, weeklyEventAt } from '@wobble/shared/protocol';
import type { QuestActivation, QuestInstance, QuestMatchResult, QuestState } from '../../../src/config/quests';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { activateQuests, captureQuestMatch, settleQuestMatch } from '../../../src/profile/quest-model';
import { parseQuestState } from '../../../src/storage/quest-codec';

// #2441: the eight new weekly modes start on 2026-12-28. A quest save drawn before the switch must still read after it, and a
// match of a new mode counts for W15 under exactly the mode's rules, like any event match (the rule class is unchanged).
const WEEK = 604800000;
const ZONE = 'Europe/Berlin', WEST = 'America/New_York';
const inventory = { colors: ['Blau', 'Rot', 'Grün'], items: ['bumps'], balls: ['ball:logo'] };
const board = (profileId: string, now: number, zone = ZONE): QuestState => {
  const a: QuestActivation = { profileId, now, zone, inventory, intentional: false, event: weeklyEventAt(now) };
  return activateQuests(undefined, a, { claim: true }).state;
};
const w15 = (s: QuestState): QuestInstance | undefined => s.weekly.quests.find(q => q.typeId === 'W15');
/** The first profile whose board drawn at `now` holds W15. */
function profileAt(now: number, zone = ZONE): string {
  for (let n = 0; n < 400; n++) if (w15(board(`s${n}`, now, zone))) return `s${n}`;
  throw new Error('no W15 board');
}
const roundTrip = (s: QuestState) => parseQuestState(JSON.parse(JSON.stringify(s)));

describe('quest boards across the 2026-12-28 switch (#2441)', () => {
  const draws: [string, number, string][] = [
    ['Wednesday before the switch (version 2 week)', Date.UTC(2026, 11, 23, 12), ZONE],
    ['Saturday before the switch, the last draw with a day left', Date.UTC(2026, 11, 26, 12), ZONE],
    ['New York, Wednesday before the switch', Date.UTC(2026, 11, 23, 12), WEST],
    ['Wednesday after the switch (version 3 week)', Date.UTC(2026, 11, 30, 12), ZONE],
  ];
  it.each(draws)('reads a saved board drawn: %s', (_name, now, zone) => {
    const pid = profileAt(now, zone), s = board(pid, now, zone);
    expect(roundTrip(s)).toEqual(s);
    const q = w15(s)!;
    expect(eventForWeek(q.params.eventWeek!)?.eventId).toBe(q.params.eventId);
  });

  it('reads a board saved before the switch and still holding its version 2 event, after the switch', () => {
    const now = Date.UTC(2026, 11, 23, 12), pid = profileAt(now);
    const saved = JSON.parse(JSON.stringify(board(pid, now))) as QuestState;
    expect(w15(saved)!.params.eventWeek).toBe('2026-12-21');
    expect(parseQuestState(saved)).toEqual(board(pid, now));
    // The codec reads no clock, so the answer is the same on every day; a mode of the new schedule is not named by it.
    expect(eventForWeek('2026-12-21')!.catalogVersion).toBe(2);
  });

  it('keeps a New York week and its W15 when the new schedule starts inside that week (Monday 02:00 UTC is still Sunday there)', () => {
    const now = Date.UTC(2026, 11, 23, 12), pid = profileAt(now, WEST), s = board(pid, now, WEST), q = w15(s)!;
    const at = EVENT_SWITCH_MS + 2 * 3600000;
    const later = activateQuests(s, { profileId: pid, now: at, zone: WEST, inventory, intentional: false, event: weeklyEventAt(at) }, { claim: true }).state;
    expect(later.weekly.key).toBe('2026-12-21');
    expect(w15(later)).toEqual(q);
    expect(roundTrip(later)).toEqual(later);
  });
});

// An outdated tab (loaded before the deploy, no forced reload) draws a weekly board after the switch with the OLD schedule's mode
// for that week, e.g. { eventWeek: '2026-12-28', eventId: 'mini' } where the schedule now says 'moon-wall'. That one row must not
// make the whole save unreadable for the profile on every device. Like an old scaled week, the week is dropped (its key stays and the
// next activation redraws it) unless a quest in it is already claimed: a claim is never discarded, so that week reads as it is.
describe('a week drawn by an outdated tab with the old schedule\'s mode (#2441)', () => {
  const NOW = Date.UTC(2026, 11, 30, 12), WEEK_ID = '2026-12-28';
  const canonical = eventForWeek(WEEK_ID)!.eventId, stale = canonical === 'mini' ? 'jupiter' : 'mini';
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const staled = (pid: string): QuestState => { const s = clone(board(pid, NOW)); w15(s)!.params.eventId = stale; return s; };

  it('reads the save, drops that week\'s quests and keeps its key, the daily quests and the zone', () => {
    const pid = profileAt(NOW), saved = staled(pid), read = parseQuestState(clone(saved))!;
    expect(read).not.toBeNull();
    expect(read.weekly).toEqual({ ...saved.weekly, quests: [] });
    expect(read.daily).toEqual(saved.daily);
    expect([read.zone, read.settlementSequence]).toEqual([saved.zone, saved.settlementSequence]);
    expect(parseQuestState(clone(read))).toEqual(read);
  });

  it('redraws the week with the scheduled mode on the next activation', () => {
    const pid = profileAt(NOW), read = parseQuestState(staled(pid))!;
    const next = activateQuests(read, { profileId: pid, now: NOW, zone: ZONE, inventory, intentional: false, event: weeklyEventAt(NOW) }, { claim: true }).state;
    expect(next.weekly.key).toBe(read.weekly.key);
    expect(next.weekly.quests).toHaveLength(5);
    expect(w15(next)!.params).toEqual({ eventWeek: WEEK_ID, eventId: canonical });
    expect(next.weekly.quests.every(q => q.progress === 0 && !q.receipt)).toBe(true);
    expect(next.daily).toEqual(read.daily);
    expect(parseQuestState(clone(next))).toEqual(next);
  });

  it('keeps the week as it is when a quest in it is already claimed, so no claim is lost', () => {
    const pid = profileAt(NOW), saved = staled(pid), q = w15(saved)!;
    Object.assign(q, { progress: q.target, receipt: `quest:${q.id}` });
    expect(parseQuestState(clone(saved))).toEqual(saved);
    const other = clone(staled(pid)), r = other.weekly.quests.find(x => x.typeId !== 'W15')!;
    Object.assign(r, { progress: r.target, receipt: `quest:${r.id}` });
    expect(parseQuestState(clone(other))).toEqual(other);
  });

  it('treats an archived week the same way: dropped without a claim, kept with one; the current week and the dailies are untouched', () => {
    const before = Date.UTC(2026, 11, 23, 12), pid = profileAt(before);
    const old = board(pid, before), later = Date.UTC(2027, 0, 6, 12);
    const roll = (state: QuestState) => clone(activateQuests(state, { profileId: pid, now: later, zone: ZONE, inventory, intentional: false, inFlightInstanceIds: state.weekly.quests.map(q => q.id), event: weeklyEventAt(later) }, { claim: true }).state);
    const rolled = roll(old);
    const archivedWeekly = (s: QuestState) => s.archived.find(p => p.kind === 'weekly')!;
    expect(archivedWeekly(rolled)).toBeDefined();
    const arch = archivedWeekly(rolled), row = arch.quests.find(q => q.typeId === 'W15')!;
    row.params.eventId = stale;
    const read = parseQuestState(clone(rolled))!;
    expect(read).not.toBeNull();
    expect(read.archived.some(p => p.kind === 'weekly')).toBe(false);
    expect(read.weekly).toEqual(rolled.weekly);
    expect(read.daily).toEqual(rolled.daily);
    Object.assign(row, { progress: row.target, receipt: `quest:${row.id}` });
    expect(parseQuestState(clone(rolled))).toEqual(rolled);
  });

  it('still rejects a W15 that names no event week of this board, and a second W15', () => {
    const pid = profileAt(NOW), bad = staled(pid);
    w15(bad)!.params.eventWeek = '2026-12-07';
    expect(parseQuestState(clone(bad))).toBeNull();
    const garbled = staled(pid);
    w15(garbled)!.params.eventWeek = 'not-a-week';
    expect(parseQuestState(clone(garbled))).toBeNull();
    const extra = staled(pid);
    (w15(extra)!.params as Record<string, unknown>).more = 1;
    expect(parseQuestState(clone(extra))).toBeNull();
  });

  // #2643: an event id this build does not know can come from a newer build (a mode added later) that an older tab, a cached
  // build or a rolled-back server reads. It is a stale week, not a broken save: the week is dropped and redrawn, nothing else is lost.
  it.each(['nonsense', 'Mini', '__proto__', 'moon-wall ', 'a-mode-of-a-later-build'])('repairs the unknown event id %j like a stale week', id => {
    const pid = profileAt(NOW), saved = staled(pid);
    w15(saved)!.params.eventId = id;
    const read = parseQuestState(clone(saved))!;
    expect(read).not.toBeNull();
    expect(read.weekly).toEqual({ ...saved.weekly, quests: [] });
    expect(read.daily).toEqual(saved.daily);
    expect([read.zone, read.settlementSequence]).toEqual([saved.zone, saved.settlementSequence]);
    // A claimed quest in that week is never discarded: the week reads as it is.
    const claimed = staled(pid), q = w15(claimed)!;
    Object.assign(q, { progress: q.target, receipt: `quest:${q.id}` });
    q.params.eventId = id;
    expect(parseQuestState(clone(claimed))).toEqual(claimed);
  });

  it.each([[''], [5], [null], [['mini']], ['x'.repeat(257)]])('still rejects the malformed event id %j', id => {
    const bad = staled(profileAt(NOW));
    (w15(bad)!.params as Record<string, unknown>).eventId = id;
    expect(parseQuestState(clone(bad))).toBeNull();
  });

  it.each(EVENT_PRESETS_V3.map(p => p.eventId).filter(id => id !== canonical))('reads the real mode %s as a stale week, not a broken save', id => {
    const pid = profileAt(NOW), saved = staled(pid);
    w15(saved)!.params.eventId = id;
    expect(parseQuestState(clone(saved))!.weekly).toEqual({ ...saved.weekly, quests: [] });
  });
});

describe('W15 counts a match of each new mode only under exactly its rules (#2441)', () => {
  const won: QuestMatchResult = { endKind: 'normal', winner: 1, setScores: [[3, 15]], touches: [10, 20], smashes: [0, 1] };
  const modes = Array.from({ length: 14 }, (_, i) => weeklyEventAt(EVENT_SWITCH_MS + i * WEEK))
    .filter(e => !['jupiter', 'moon', 'mini', 'moon-huge', 'slow-mini', 'slow-jupiter'].includes(e.eventId));
  function progress(event: ReturnType<typeof weeklyEventAt>, rules: RuleInputs, identity: { weekId: string; eventId: string } | undefined): number {
    const now = event.startsAt + 2 * 86400000, pid = profileAt(now);
    const s = board(pid, now);
    const capture = captureQuestMatch(s, { matchId: 'm', profileId: pid, side: 0, rules, loadout: { color: 'Blau', items: [], ball: '' }, ...(rules.mode === 'bot' ? { botLevel: 1 } : {}), ...(identity ? { event: identity } : {}) });
    return w15(settleQuestMatch(s, capture, won, { claim: true }).state)!.progress;
  }

  it('has all eight modes in the first block', () => {
    expect(modes).toHaveLength(8);
  });

  it.each(['heat-up', 'blitz', 'giants', 'ants', 'trampoline', 'moon-wall', 'smash-court', 'rubber-ball'])('%s', id => {
    const event = modes.find(e => e.eventId === id)!, identity = { weekId: event.weekId, eventId: event.eventId };
    for (const mode of ['bot', 'online'] as const) expect(progress(event, eventRuleInputs(event, mode), identity), `${mode} under the event rules`).toBe(1);
    // One changed rule, a Custom match with the same rules and no event identity, and Turbo each count nothing.
    const changed = eventRuleInputs(event, 'bot');
    changed.custom = { ...changed.custom, points: 21 };
    expect(progress(event, changed, identity), 'one rule changed').toBe(0);
    expect(progress(event, { ...eventRuleInputs(event, 'bot'), turbo: true }, identity), 'Turbo').toBe(0);
    expect(progress(event, eventRuleInputs(event, 'bot'), undefined), 'no event identity').toBe(0);
    expect(progress(event, { mode: 'bot', custom: { ...CUSTOM_DEFAULT, ...event.rules }, turbo: false, setsMode: 1 }, undefined), 'plain Custom match').toBe(0);
    const other = eventForWeek(weeklyEventAt(event.startsAt + WEEK).weekId)!;
    expect(progress(event, eventRuleInputs(event, 'bot'), { weekId: other.weekId, eventId: other.eventId }), 'another week').toBe(0);
  });
});
