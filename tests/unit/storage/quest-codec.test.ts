import { describe, expect, it } from 'vitest';
import { parseQuestState } from '../../../src/storage/quest-codec';
import { activateQuests } from '../../../src/profile/quest-model';
import type { QuestState, QuestTypeId } from '../../../src/config/quests';
import { decodeStats, encodeStats } from '../../../src/storage/stats-codec';
import { newProfileStats } from '../../../src/profile/model';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import { oldWeeklyRow, weeklyTypes, withOldWeek } from './old-weekly';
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
    expect(ids.size).toBe(36);
  });
  it('allows a receipt only at the target, and only the matching one', () => {
    const s = board(), q = s.daily.quests[0]!;
    q.progress = q.target;
    // A finished quest without a receipt waits for its claim (#1408).
    expect(parseQuestState(s)).toEqual(s);
    q.receipt = `quest:${q.id}x`;
    expect(parseQuestState(s)).toBeNull();
    q.receipt = `quest:${q.id}`;
    expect(parseQuestState(s)).toEqual(s);
    q.progress = 0;
    expect(parseQuestState(s)).toBeNull();
  });
  it('accepts the economy opening\'s receipt `opening` at any progress, as the server writes it (#1539)', () => {
    const s = board(), q = s.daily.quests[0]!;
    q.receipt = 'opening';
    // The opening closes a quest the snapshot shows as claimed whatever the server's progress: also below the target.
    expect(parseQuestState(s)).toEqual(s);
    q.progress = q.target;
    expect(parseQuestState(s)).toEqual(s);
    q.receipt = 'openingx';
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
    expect(parseQuestState(s)).toBeNull();
    Object.assign(q, {
      typeId: 'W04',
      target: 3,
      progress: 1,
      distinct: ['Rot'],
      goalUpdated: true
    });
    expect(parseQuestState(s)).toEqual(s);
  });
  /** An old-shape save with `r` days left in its week. */
  const oldBoard = (r = 5, now = Date.UTC(2026, 10, 11)): QuestState => withOldWeek(board(now), r);
  it('drops a week assigned under the old scaled rules and keeps the rest of the save', () => {
    const s = oldBoard();
    s.settlementSequence = 4;
    // A real save goes through JSON before it is read.
    const parsed = parseQuestState(JSON.parse(JSON.stringify(s)))!;
    expect(parsed).not.toBeNull();
    expect(parsed.daily).toEqual(s.daily);
    expect(parsed.settlementSequence).toBe(4);
    expect(parsed.zone).toBe(s.zone);
    expect(parsed.weekly.quests).toEqual([]);
    expect(parsed.weekly.key).toBe(s.weekly.key);
    // The returned state passes its own re-parse.
    expect(parseQuestState(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
    // Activation draws the fresh full-week quests at the stored week and pays the full gold.
    const fresh = activateQuests(parsed, { profileId: 'p', now: Date.UTC(2026, 10, 11), zone: 'Europe/Berlin', intentional: false, inventory: { colors: [], items: [], balls: [] } }).state;
    expect(fresh.weekly.key).toBe('2026-11-09');
    expect(fresh.weekly.quests.map(q => q.gold)).toEqual([100, 100, 100, 150, 150]);
    expect(fresh.daily).toEqual(s.daily);
    expect(parseQuestState(JSON.parse(JSON.stringify(fresh)))).toEqual(fresh);
  });
  it('drops every row the old code could write: all days left, weekly types and catalogue targets', () => {
    let cases = 0;
    for (let r = 1; r <= 7; r++) {
      const pairs: [[QuestTypeId, number], [QuestTypeId, number]][] = [];
      for (const type of weeklyTypes('R')) {
        for (const t of questDefinition(type)!.targets) pairs.push([[type, t], ['W05', 10]]);
      }
      for (const type of weeklyTypes('V')) {
        for (const t of questDefinition(type)!.targets) pairs.push([['W04', 4], [type, t]]);
      }
      for (const [[a, ta], [b, tb]] of pairs) {
        // The old code never assigned a visit quest that needed more days than were left.
        if ((a === 'W01' && ta > r) || r < 1) continue;
        const s = withOldWeek(board(Date.UTC(2026, 10, 11)), r, [a, b], [ta, tb]);
        s.settlementSequence = 9;
        const parsed = parseQuestState(JSON.parse(JSON.stringify(s)));
        expect(parsed, `${a}/${ta} ${b}/${tb} r=${r}`).not.toBeNull();
        expect(parsed!.weekly).toEqual({ ...s.weekly, quests: [] });
        expect({ ...parsed!, weekly: s.weekly }).toEqual(s);
        cases++;
      }
    }
    expect(cases).toBeGreaterThan(150);
  });
  it('treats r = 7 as old gold 30 and 50 with the full catalogue target', () => {
    const [r, v] = oldBoard(7).weekly.quests as [QuestState['weekly']['quests'][number], QuestState['weekly']['quests'][number]];
    expect([r.gold, v.gold, r.target, v.target]).toEqual([30, 50, 4, 10]);
    expect(parseQuestState(oldBoard(7))!.weekly.quests).toEqual([]);
  });
  it('never reaches the clamp to 1: the smallest old gold is 4 and the smallest scaled target is 1', () => {
    for (let r = 1; r <= 7; r++) {
      expect(Math.floor(30 * r / 7)).toBeGreaterThanOrEqual(4);
      for (const type of [...weeklyTypes('R'), ...weeklyTypes('V')]) {
        for (const t of questDefinition(type)!.targets) expect(Math.ceil(t * r / 7)).toBeGreaterThanOrEqual(1);
      }
    }
  });
  it('bounds a scaled visit quest by the days left: target and visit window', () => {
    const visit = (r: number, target: number, distinct: string[]): QuestState => {
      const s = oldBoard(r);
      Object.assign(s.weekly.quests[0]!, oldWeeklyRow('p', s.weekly.key, 'W01', r, target), { distinct, progress: distinct.length });
      return s;
    };
    expect(parseQuestState(visit(4, 3, ['2026-11-12']))!.weekly.quests).toEqual([]);
    expect(parseQuestState(visit(4, 3, ['2026-11-11']))).toBeNull();
    expect(parseQuestState(visit(7, 3, ['2026-11-09']))!.weekly.quests).toEqual([]);
    expect(parseQuestState(visit(4, 5, []))).toBeNull();
    expect(parseQuestState(visit(2, 3, []))).toBeNull();
  });
  it('accepts a scaled repaired goal only with the old gold and a target of 2 or 3', () => {
    const repaired = (target: number, gold?: number): QuestState => {
      const s = oldBoard();
      Object.assign(s.weekly.quests[0]!, { typeId: 'W04', target, goalUpdated: true, ...(gold ? { gold } : {}) });
      return s;
    };
    expect(parseQuestState(repaired(2))!.weekly.quests).toEqual([]);
    expect(parseQuestState(repaired(3))!.weekly.quests).toEqual([]);
    expect(parseQuestState(repaired(4))).toBeNull();
    expect(parseQuestState(repaired(2, 17))).toBeNull();
  });
  it('drops an old scaled weekly week at any week key, also an archived one', () => {
    expect(parseQuestState(oldBoard(5, Date.UTC(2026, 10, 25)))!.weekly.quests).toEqual([]);
    const t = board(Date.UTC(2026, 10, 25));
    const day = board(Date.UTC(2026, 10, 24)).daily;
    t.archived = [oldBoard().weekly, day];
    expect(parseQuestState(t)!.archived).toEqual([day]);
  });
  it('accepts a weekly period with an empty quest list and a valid frame, and keeps it as it is', () => {
    const s = board(Date.UTC(2026, 10, 11));
    s.weekly.quests = [];
    expect(parseQuestState(JSON.parse(JSON.stringify(s)))).toEqual(s);
    s.weekly.key = '2026-11-10';
    expect(parseQuestState(s)).toBeNull();
  });
  it('rejects every invalid weekly set that is not exactly the old scaled shape', () => {
    const mutations: [string, (t: QuestState) => void][] = [
      ['mixed old and full rows', t => { Object.assign(t.weekly.quests[1]!, { typeId: 'W05', target: 10, gold: 150 }); }],
      ['wrong gold', t => { t.weekly.quests[0]!.gold = 9000; }],
      ['lowered target', t => { t.weekly.quests[1]!.target = 1; }],
      ['duplicate distinct', t => { Object.assign(t.weekly.quests[0]!, { typeId: 'W02', target: 3, progress: 2, distinct: ['Rot', 'Rot'] }); }],
      ['wrong owner', t => { t.weekly.quests[0]!.id = t.weekly.quests[0]!.id.replace('p:', 'other:'); }],
      ['unknown typeId', t => { t.weekly.quests[0]!.typeId = 'W99'; }],
      ['rows with different days left', t => { Object.assign(t.weekly.quests[1]!, oldWeeklyRow('p', t.weekly.key, 'W05', 3, 10)); }],
      ['bad key', t => { t.weekly.key = '2026-11-10'; }],
      ['bad kind', t => { t.weekly.kind = 'daily' as 'weekly'; }],
      // Version 2 (#1586) is a valid weekly version, 3 (#3100) only with a run quest; 4 is no catalogue yet.
      ['version 3 without a run quest', t => { t.weekly.catalogueVersion = 3; }],
      ['bad catalogue version', t => { t.weekly.catalogueVersion = 4 as 1; }],
    ];
    expect(parseQuestState(oldBoard())).not.toBeNull();
    for (const [name, mutate] of mutations) {
      const t = oldBoard();
      mutate(t);
      expect(parseQuestState(t), name).toBeNull();
    }
  });
  it('rejects a full-week weekly slot with a lowered target', () => {
    const s = board(Date.UTC(2026, 10, 11));
    const v = s.weekly.quests[3]!;
    Object.assign(v, { typeId: 'W05', target: 10, gold: 150, progress: 0, distinct: [], params: {} });
    expect(parseQuestState(s)).toEqual(s);
    v.target = 1;
    expect(parseQuestState(s)).toBeNull();
  });
  it('does not bound a full-week visit quest by days left: its target list and the week window are the only limits', () => {
    const s = board(Date.UTC(2026, 10, 15));
    const r = s.weekly.quests[0]!;
    Object.assign(r, { typeId: 'W01', target: 5, gold: 100, progress: 1, distinct: ['2026-11-15'], params: {} });
    expect(parseQuestState(s)).toEqual(s);
    r.target = 6;
    expect(parseQuestState(s)).toBeNull();
    r.target = 5;
    r.progress = 1;
    r.distinct = ['2026-11-08'];
    expect(parseQuestState(s)).toBeNull();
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
    expect(parseQuestState(s)).toBeNull();
  });
  describe('a stored Moon quest of before #2492 (gravity 0.55)', () => {
    /** Turns the quest in the slot of `typeId` on `period` into that type, as an old save held it: Moon at 0.55. */
    const asOldMoon = (period: QuestState['daily'], typeId: 'D14' | 'W10') => {
      const def = questDefinition(typeId)!, q = period.quests.find(x => x.slot === def.slot)!;
      Object.assign(q, { typeId, target: def.targets[0], gold: def.gold, params: { rule: 'gravity', value: 0.55 } });
      return q;
    };
    it('loads a daily and a weekly one with the current value, progress and receipt kept', () => {
      const s = board(Date.UTC(2026, 10, 11)), d = asOldMoon(s.daily, 'D14'), w = asOldMoon(s.weekly, 'W10');
      d.progress = 1; w.progress = 0;
      const read = parseQuestState(JSON.parse(JSON.stringify(s)));
      expect(read).not.toBeNull();
      expect(read!.daily.quests.find(q => q.id === d.id)).toMatchObject({ typeId: 'D14', progress: 1, params: { rule: 'gravity', value: 0.7 } });
      expect(read!.weekly.quests.find(q => q.id === w.id)).toMatchObject({ typeId: 'W10', params: { rule: 'gravity', value: 0.7 } });
      expect(parseQuestState(read)).toEqual(read);
    });
    it('loads an archived one, and leaves the stored object untouched', () => {
      const prev = board(Date.UTC(2026, 10, 10)), today = board(Date.UTC(2026, 10, 11));
      asOldMoon(prev.daily, 'D14');
      const s = clone(today);
      s.archived = [prev.daily];
      const stored = JSON.stringify(s);
      const read = parseQuestState(s);
      expect(read?.archived[0]?.quests.some(q => q.typeId === 'D14' && q.params.value === 0.7)).toBe(true);
      expect(JSON.stringify(s)).toBe(stored);
    });
    it('still refuses a gravity value that was never a Moon value, and 0.55 on a quest of another value', () => {
      const s = board(Date.UTC(2026, 10, 11));
      asOldMoon(s.daily, 'D14').params.value = 0.56;
      expect(parseQuestState(s)).toBeNull();
      const t = board(Date.UTC(2026, 10, 11));
      Object.assign(asOldMoon(t.daily, 'D14'), { typeId: 'D13' });
      expect(parseQuestState(t)).toBeNull();
    });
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
