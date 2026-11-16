import { describe, expect, it } from 'vitest';
import { parseQuestState } from '../../../src/storage/quest-codec';
import { activateQuests } from '../../../src/profile/quest-model';
import type { QuestState } from '../../../src/config/quests';
import { decodeStats, encodeStats } from '../../../src/storage/stats-codec';
import { newProfileStats } from '../../../src/profile/model';
export function board(now = Date.UTC(2026, 10, 9), profileId = 'p'): QuestState {
  return activateQuests(undefined, {
    profileId,
    now,
    zone: 'Europe/Berlin',
    intentional: false,
    inventory: {
      colors: ['Rot', 'Blau', 'Grün'],
      items: ['cap'],
      balls: ['ball:logo']
    }
  }).state;
}
const clone = (s: QuestState) => structuredClone(s);
/** A weekly set that is not a valid full week is replaced, so the parse keeps the save but empties the week. */
const droppedWeek = (s: QuestState): boolean => parseQuestState(s)?.weekly.quests.length === 0;
describe('quest codec', () => {
  it('accepts generated boards across all weekdays, targets and catalogue candidates', () => {
    const ids = new Set<string>();
    for (let day = 9; day <= 15; day++) {
      for (let n = 0; n < 180; n++) {
        const state = board(Date.UTC(2026, 10, day), `p${n}`);
        state.daily.quests.forEach(q => ids.add(q.typeId));
        state.weekly.quests.forEach(q => ids.add(q.typeId));
        expect(parseQuestState(JSON.parse(JSON.stringify(state)))).toEqual(state);
      }
    }
    expect(ids.size).toBe(32);
  });
  it('requires atomic completed progress and a matching receipt', () => {
    const s = board(), q = s.daily.quests[0]!;
    q.progress = q.target;
    expect(parseQuestState(s)).toBeNull();
    q.receipt = `quest:${q.id}`;
    expect(parseQuestState(s)).toEqual(s);
    q.progress = 0;
    expect(parseQuestState(s)).toBeNull();
  });
  it('rejects unsafe, unsupported and inconsistent persisted state', () => {
    const mutations: ((s: QuestState) => void)[] = [
      s => {
        s.schemaVersion = 2 as 1;
      }, s => {
        s.zone = 'Mars/Olympus';
      },
      s => {
        s.settlementSequence = Number.MAX_SAFE_INTEGER + 1;
      }, s => {
        s.settlementSequence = -1;
      },
      s => {
        s.daily.key = '2026-02-30';
      }, s => {
        s.weekly.key = '2026-11-10';
      },
      s => {
        s.daily.catalogueVersion = 2 as 1;
      }, s => {
        s.daily.quests.pop();
      },
      s => {
        s.daily.quests[0]!.gold = 9000;
      }, s => {
        s.daily.quests[0]!.target = 9000;
      },
      s => {
        s.daily.quests[0]!.typeId = 'D99';
      }, s => {
        s.daily.quests[0]!.params = { rule: 'speed', value: 9 };
      },
      s => {
        s.daily.quests[0]!.progress = -1;
      }, s => {
        s.daily.quests[0]!.distinct = ['x'];
      },
      s => {
        s.daily.quests[0]!.id = 'other';
      }, s => {
        s.daily.quests[0]!.goalUpdated = true;
      },
      s => {
        s.archived = [clone(s).daily, clone(s).daily];
      },
    ];
    for (const mutate of mutations) {
      const state = board();
      mutate(state);
      expect(parseQuestState(state)).toBeNull();
    }
    for (const value of [null, undefined, [], 1, 'x']) {
      expect(parseQuestState(value)).toBeNull();
    }
  });
  it('accepts capped distinct progress, partial-week visits and repaired W02 goals', () => {
    const s = board(Date.UTC(2026, 10, 11));
    const q = s.weekly.quests[0]!;
    Object.assign(q, {
      typeId: 'W01',
      target: 3,
      gold: 100,
      progress: 1,
      distinct: ['2026-11-11'],
      params: {}
    });
    expect(parseQuestState(s)).toEqual(s);
    q.distinct = ['2026-11-11', '2026-11-11'];
    expect(droppedWeek(s)).toBe(true);
    Object.assign(q, {
      typeId: 'W04',
      target: 3,
      progress: 1,
      distinct: ['Rot'],
      goalUpdated: true
    });
    expect(parseQuestState(s)).toEqual(s);
  });
  const scaledWeek = (s: QuestState, mixed = false): void => {
    const [r, v] = [s.weekly.quests[0]!, s.weekly.quests[1]!];
    Object.assign(r, { typeId: 'W04', target: 3, gold: 21, progress: 0, distinct: [], params: {} });
    Object.assign(v, { typeId: 'W05', target: mixed ? 10 : 8, gold: mixed ? 150 : 35, progress: 0, distinct: [], params: {} });
  };
  it('drops a week assigned under the old scaled rules and keeps the rest of the save', () => {
    const s = board(Date.UTC(2026, 10, 11));
    s.settlementSequence = 4;
    scaledWeek(s);
    // A real save goes through JSON before it is read.
    const parsed = parseQuestState(JSON.parse(JSON.stringify(s)))!;
    expect(parsed).not.toBeNull();
    expect(parsed.daily).toEqual(s.daily);
    expect(parsed.settlementSequence).toBe(4);
    expect(parsed.zone).toBe(s.zone);
    expect(parsed.weekly.quests).toEqual([]);
    expect(parsed.weekly.key < s.weekly.key).toBe(true);
    // Activation draws the fresh full-week quests at the stored week and pays the full gold.
    const fresh = activateQuests(parsed, { profileId: 'p', now: Date.UTC(2026, 10, 11), zone: 'Europe/Berlin', intentional: false, inventory: { colors: [], items: [], balls: [] } }).state;
    expect(fresh.weekly.key).toBe('2026-11-09');
    expect(fresh.weekly.quests.map(q => q.gold)).toEqual([100, 150]);
    expect(fresh.daily).toEqual(s.daily);
    expect(parseQuestState(JSON.parse(JSON.stringify(fresh)))).toEqual(fresh);
  });
  it('drops an old scaled weekly week at any week key, also an archived one', () => {
    const s = board(Date.UTC(2026, 10, 25));
    scaledWeek(s);
    expect(parseQuestState(s)!.weekly.quests).toEqual([]);
    const t = board(Date.UTC(2026, 10, 25));
    const old = board(Date.UTC(2026, 10, 11));
    scaledWeek(old);
    t.archived = [old.weekly];
    expect(parseQuestState(t)!.archived).toEqual([]);
  });
  it('drops any weekly set that is not a valid full week, but rejects a broken weekly frame', () => {
    const s = board(Date.UTC(2026, 10, 11));
    scaledWeek(s, true);
    expect(parseQuestState(s)!.weekly.quests).toEqual([]);
    for (const mutate of [(t: QuestState) => { t.weekly.key = '2026-11-10'; }, (t: QuestState) => { t.weekly.kind = 'daily' as 'weekly'; }, (t: QuestState) => { t.weekly.catalogueVersion = 2 as 1; }, (t: QuestState) => { t.weekly.quests = 'x' as never; }]) {
      const t = board(Date.UTC(2026, 10, 11));
      scaledWeek(t);
      mutate(t);
      expect(parseQuestState(t)).toBeNull();
    }
  });
  it('rejects a full-week weekly slot with a lowered target', () => {
    const s = board(Date.UTC(2026, 10, 11));
    const v = s.weekly.quests[1]!;
    Object.assign(v, { typeId: 'W05', target: 10, gold: 150, progress: 0, distinct: [], params: {} });
    expect(parseQuestState(s)).toEqual(s);
    v.target = 1;
    expect(droppedWeek(s)).toBe(true);
  });
  it('does not bound a full-week visit quest by days left: its target list and the week window are the only limits', () => {
    const s = board(Date.UTC(2026, 10, 15));
    const r = s.weekly.quests[0]!;
    Object.assign(r, { typeId: 'W01', target: 5, gold: 100, progress: 1, distinct: ['2026-11-15'], params: {} });
    expect(parseQuestState(s)).toEqual(s);
    r.target = 6;
    expect(droppedWeek(s)).toBe(true);
    r.target = 5;
    r.progress = 1;
    r.distinct = ['2026-11-08'];
    expect(droppedWeek(s)).toBe(true);
  });
  it('rejects noncanonical Custom parameters and a weekly slot whose gold does not match its sibling', () => {
    const s = board(Date.UTC(2026, 10, 11)), q = s.daily.quests[1]!;
    Object.assign(q, {
      typeId: 'D13',
      target: 1,
      params: { rule: 'gravity', value: 1.4 }
    });
    expect(parseQuestState(s)).toEqual(s);
    q.params.value = 0.55;
    expect(parseQuestState(s)).toBeNull();
    q.params.value = 1.4;
    q.params.botLevel = 1;
    expect(parseQuestState(s)).toBeNull();
    delete q.params.botLevel;
    s.weekly.quests[1]!.gold = 50;
    expect(droppedWeek(s)).toBe(true);
  });
  it('retains only one older archived period per kind', () => {
    const s = board();
    s.archived = [board(Date.UTC(2026, 10, 8)).daily, board(Date.UTC(2026, 10, 2)).weekly];
    expect(parseQuestState(s)).toEqual(s);
    s.archived.push(clone(s).daily);
    expect(parseQuestState(s)).toBeNull();
  });
  it('keeps legacy bytes and opaque future or malformed quest payloads without activation or payout', () => {
    const legacy = encodeStats({ ...newProfileStats(), gold: 17, goldEarned: 17 });
    expect(encodeStats(decodeStats(legacy))).toBe(legacy);
    expect(decodeStats(legacy)).not.toHaveProperty('quests');
    for (const quests of [board(), { schemaVersion: 7, future: [1, 2] }, { schemaVersion: 1, broken: true }, null, 'damaged']) {
      const raw = JSON.stringify({
        ...newProfileStats(),
        gold: 17,
        goldEarned: 17,
        quests
      });
      expect(encodeStats(decodeStats(raw))).toBe(raw);
    }
  });
});
