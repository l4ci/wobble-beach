import { describe, expect, it } from 'vitest';
import { eventForWeek, weeklyEventAt } from '@wobble/shared/protocol';
import type { QuestActivation, QuestInstance, QuestMatchResult, QuestState } from '../../../src/config/quests';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { activateQuests, captureQuestMatch, claimQuest, settleQuestMatch } from '../../../src/profile/quest-model';
import { questClaimable, questDefinition } from '../../../src/profile/quest-catalogue';
import { parseQuestState } from '../../../src/storage/quest-codec';

// #1586: the weekly quest W15 asks for three normally ended matches of the event the board names.
// One feature file, not the per-module quest suites (#1662): W15 crosses activation, capture, settlement, claim and the codec,
// and every case needs the same event clock and the profile whose board holds W15. Split by module, each suite would copy them.
/** Wednesday 2026-11-25 12:00 UTC: the event of the UTC week of 2026-11-23 runs. */
const WED = Date.UTC(2026, 10, 25, 12);
const EVENT = weeklyEventAt(WED);
const ZONE = 'Europe/Berlin', WEST = 'America/New_York';
/** Monday 2026-11-30 02:00 UTC: the next event runs; in New York it is still Sunday of the week of 2026-11-23. */
const NEXT_EVENT = Date.UTC(2026, 10, 30, 2);
const inventory = { colors: ['Blau', 'Rot', 'Grün'], items: ['bumps'], balls: ['ball:logo'] };
const input = (profileId: string, over: Partial<QuestActivation> = {}): QuestActivation =>
  ({ profileId, now: WED, zone: ZONE, inventory, intentional: false, event: EVENT, ...over });
const board = (profileId: string, over: Partial<QuestActivation> = {}): QuestState => activateQuests(undefined, input(profileId, over), { claim: true }).state;
const w15 = (s: QuestState): QuestInstance | undefined => s.weekly.quests.find(q => q.typeId === 'W15');
/** The first profile whose board drawn with the event holds W15. */
function eventProfile(): string {
  for (let n = 0; n < 200; n++) if (w15(board(`e${n}`))) return `e${n}`;
  return 'e0';
}
const won: QuestMatchResult = { endKind: 'normal', winner: 1, setScores: [[3, 15]], touches: [10, 20], smashes: [0, 1] };
function settled(s: QuestState, profileId: string, rules: RuleInputs, event: { weekId: string; eventId: string } | undefined, result = won, botLevel = 2) {
  const capture = captureQuestMatch(s, { matchId: 'm', profileId, side: 0, rules, loadout: { color: 'Blau', items: [], ball: '' }, ...(rules.mode === 'bot' ? { botLevel } : {}), ...(event ? { event } : {}) });
  return settleQuestMatch(s, capture, result, { claim: true }).state;
}
const identity = { weekId: EVENT.weekId, eventId: EVENT.eventId };

describe('W15 event quest (#1586)', () => {
  it.each([
    [2, undefined, EVENT.endsAt - 1, false],
    [3, undefined, EVENT.endsAt - 1, true],
    [4, undefined, EVENT.endsAt - 1, true],
    [3, 'paid', EVENT.endsAt - 1, false],
    [3, undefined, EVENT.endsAt, false],
    [3, undefined, EVENT.endsAt + 1, false],
  ] as const)('claim eligibility: progress %i, receipt %s, time %i', (progress, receipt, now, expected) => {
    const q = { ...w15(board(eventProfile()))!, progress, receipt };
    expect(questClaimable(q, now)).toBe(expected);
    expect(questClaimable({ ...q, typeId: 'W05', params: {} }, now)).toBe(progress >= q.target && !receipt);
  });

  it('is a weekly V-tier quest for 150 gold and three matches (maintainer decision of 2026-11-28)', () => {
    expect(questDefinition('W15')).toMatchObject({ slot: 'V', gold: 150, targets: [3], metric: 'matches' });
  });

  it('is drawn into a 150-gold slot of a weekly board drawn with an event, at most once, naming the running event', () => {
    let drawn = 0;
    for (let n = 0; n < 300; n++) {
      const s = board(`d${n}`);
      // 3 when the list holds a run quest (#3100), W15 or not.
      expect([1, 3]).toContain(s.daily.catalogueVersion);
      expect([2, 3]).toContain(s.weekly.catalogueVersion);
      const rows = s.weekly.quests.filter(q => q.typeId === 'W15');
      expect(rows.length).toBeLessThanOrEqual(1);
      if (!rows[0]) continue;
      drawn++;
      expect(['U', 'V']).toContain(rows[0].slot);
      expect(s.weekly.quests.reduce((n, q) => n + q.gold, 0)).toBe(600);
      expect(rows[0]).toMatchObject({ target: 3, gold: 150, params: { eventWeek: EVENT.weekId, eventId: EVENT.eventId } });
      expect(parseQuestState(JSON.parse(JSON.stringify(s)))).toEqual(s);
    }
    expect(drawn).toBeGreaterThan(30);
  });

  it('draws no W15 and no version-2 board without an event', () => {
    const s = board('plain', { event: null });
    expect(s.weekly.catalogueVersion).not.toBe(2);
    expect(w15(s)).toBeUndefined();
    expect(board('plain', { event: undefined })).toEqual(s);
  });

  it('keeps a saved week and its W15 when the next event starts inside that week, and never redraws it', () => {
    // New York's week of 2026-11-23 runs to Monday 05:00 UTC; the next event starts at Monday 00:00 UTC.
    const pid = eventProfile(), s = board(pid, { zone: WEST }), q = w15(s)!;
    const later = activateQuests(s, input(pid, { zone: WEST, now: NEXT_EVENT, event: weeklyEventAt(NEXT_EVENT) }), { claim: true }).state;
    expect(later.weekly.key).toBe('2026-11-23');
    expect(w15(later)).toEqual(q);
  });

  it('counts each normally ended event match, won or lost, against any bot level or online, up to three', () => {
    const pid = eventProfile();
    let s = board(pid);
    for (const [mode, level, result] of [['bot', 0, won], ['online', 1, { ...won, winner: 0 as const }], ['bot', 2, won], ['bot', 1, won]] as const) {
      s = settled(s, pid, eventRuleInputs(EVENT, mode), identity, result, level);
    }
    expect([w15(s)!.progress, w15(s)!.target]).toEqual([3, 3]);
  });

  it('is not drawn when its deadline is less than a day away (the late-draw cutoff)', () => {
    // Sunday 2026-11-29 12:00 UTC: the event ends in 12 hours, the Berlin week in 11.
    const sunday = Date.UTC(2026, 10, 29, 12), saturday = Date.UTC(2026, 10, 28, 12);
    const at = (now: number) => Array.from({ length: 200 }, (_, n) => board(`late${n}`, { now, event: weeklyEventAt(now) }));
    expect(at(sunday).filter(w15)).toEqual([]);
    expect(at(saturday).filter(w15).length).toBeGreaterThan(10);
  });

  it('does not count a match of another mode, another event, a Custom match with the same rules, or an unfinished one', () => {
    const pid = eventProfile(), s = board(pid);
    const other = eventForWeek('2026-11-30')!;
    const cases: [RuleInputs, { weekId: string; eventId: string } | undefined, QuestMatchResult][] = [
      [eventRuleInputs(EVENT, 'bot'), undefined, won],
      [{ mode: '2p', custom: { ...EVENT.rules }, turbo: false, setsMode: 1 }, identity, won],
      [eventRuleInputs(EVENT, 'bot'), { weekId: other.weekId, eventId: other.eventId }, won],
      [{ mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, identity, won],
      [eventRuleInputs(EVENT, 'bot'), identity, { ...won, endKind: 'afk' }],
      [eventRuleInputs(EVENT, 'bot'), identity, { ...won, endKind: 'forfeit' }],
      [eventRuleInputs(EVENT, 'bot'), identity, { ...won, replay: true }],
    ];
    for (const [rules, event, result] of cases) expect(w15(settled(s, pid, rules, event, result))!.progress).toBe(0);
  });

  it('leaves the standard quests D01 and W05 untouched by an event match', () => {
    for (let n = 0; n < 200; n++) {
      const pid = `std${n}`, s = board(pid);
      const after = settled(s, pid, eventRuleInputs(EVENT, 'bot'), identity);
      for (const q of [...after.daily.quests, ...after.weekly.quests].filter(x => x.typeId === 'D01' || x.typeId === 'W05')) expect(q.progress).toBe(0);
    }
  });

  it('pays its claim while the event runs and nothing once the event ended, though its week runs on', () => {
    const pid = eventProfile();
    let s = board(pid, { zone: WEST });
    for (let n = 0; n < 3; n++) s = settled(s, pid, eventRuleInputs(EVENT, 'bot'), identity);
    const q = w15(s)!;
    expect(q.progress).toBe(3);
    expect(claimQuest(s, q.id, EVENT.endsAt - 60_000).gold).toBe(150);
    expect(claimQuest(s, q.id, NEXT_EVENT).state).toBe(s);
    expect(claimQuest(s, q.id, NEXT_EVENT).gold).toBe(0);
  });
});

describe('W15 in the quest codec (#1586)', () => {
  const pid = eventProfile();
  const saved = () => JSON.parse(JSON.stringify(board(pid))) as QuestState & Record<string, never>;
  it('reads a version-2 board with W15 and every version-1 board as before', () => {
    expect(parseQuestState(saved())).toEqual(board(pid));
    const v1 = board(pid, { event: null });
    expect(parseQuestState(JSON.parse(JSON.stringify(v1)))).toEqual(v1);
  });
  it('rejects W15 on a version-1 board, a version-2 daily board, a wrong event week and two W15 rows', () => {
    const tamper: ((s: QuestState) => void)[] = [
      s => { s.weekly.catalogueVersion = 1; },
      s => { (s.daily as { catalogueVersion: number }).catalogueVersion = 2; },
      s => { w15(s)!.params.eventWeek = '2026-12-07'; w15(s)!.params.eventId = eventForWeek('2026-12-07')!.eventId; },
      s => { w15(s)!.params = {}; },
      s => { const q = w15(s)!, other = s.weekly.quests.find(x => x.slot !== q.slot && ['U', 'V'].includes(x.slot))!; Object.assign(other, { ...q, id: other.id, slot: other.slot }); },
    ];
    for (const t of tamper) {
      const s = saved();
      expect(w15(s)).toBeDefined();
      t(s);
      expect(parseQuestState(s)).toBeNull();
    }
  });
});
