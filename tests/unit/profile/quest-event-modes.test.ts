import { describe, expect, it } from 'vitest';
import { EVENT_SWITCH_MS, eventForWeek, weeklyEventAt } from '@wobble/shared/protocol';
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

  it('rejects a version 2 board naming a new mode of a week before the switch, and a version 3 week with an old identity', () => {
    const now = Date.UTC(2026, 11, 30, 12), pid = profileAt(now), s = JSON.parse(JSON.stringify(board(pid, now))) as QuestState;
    const q = w15(s)!;
    q.params.eventId = q.params.eventId === 'moon-wall' ? 'giants' : 'moon-wall';
    expect(parseQuestState(s)).toBeNull();
    const before = JSON.parse(JSON.stringify(board(profileAt(Date.UTC(2026, 11, 23, 12)), Date.UTC(2026, 11, 23, 12)))) as QuestState;
    w15(before)!.params.eventId = 'heat-up';
    expect(parseQuestState(before)).toBeNull();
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
