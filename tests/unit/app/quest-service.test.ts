import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQuestService, type QuestCreditEvent } from '../../../src/app/quest-service';
import { activateQuests } from '../../../src/profile/quest-model';
import { isRunQuest, questEventAt } from '../../../src/profile/quest-catalogue';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { newProfileStats } from '../../../src/profile/model';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { ProfileStats } from '../../../src/config/types';
import type { QuestCaptureInput, QuestMatchResult, QuestState } from '../../../src/config/quests';
import type { SaveResult } from '../../../src/storage/repository';
import { withOldWeek } from '../storage/old-weekly';
const inventory = {
  colors: ['Blau', 'Rot', 'Grün'],
  items: ['bumps'],
  balls: ['ball:logo']
};
const initialNow = Date.parse('2026-11-09T12:00:00Z');
function board(): QuestState {
  const state = activateQuests(undefined, {
    profileId: 'p',
    now: initialNow,
    zone: 'Europe/Berlin',
    inventory,
    intentional: false
  }).state;
  for (const q of [...state.daily.quests, ...state.weekly.quests]) {
    q.progress = q.target;
    q.receipt = `quest:${q.id}`;
    if (q.typeId === 'W01') {
      q.distinct = Array.from({ length: q.target }, (_, n) => `2026-11-${String(9 + n).padStart(2, '0')}`);
    }
    if (q.typeId === 'W02') {
      q.distinct = ['Blau', 'Rot', 'Grün'].slice(0, q.target);
    }
    if (q.typeId === 'W03') {
      q.distinct = ['0', '1', '2'].slice(0, q.target);
    }
  }
  Object.assign(state.daily.quests[0]!, {
    typeId: 'D02',
    target: 20,
    progress: 0,
    params: {},
    distinct: [],
    receipt: undefined
  });
  return state;
}

function fixture(existing = true, guest = false) {
  let now = initialNow;
  const stats: Record<string, ProfileStats> = {
    p: {
      ...newProfileStats(),
      gold: 100,
      ...(existing ? { quests: board() } : {})
    }
  };
  const writes: ProfileStats[] = [];
  const persisted: Record<string, ProfileStats> = {};
  const save = vi.fn(async (id: string, st: ProfileStats): Promise<SaveResult> => {
    const snapshot = structuredClone(st);
    writes.push(snapshot);
    persisted[id] = snapshot;
    return { ok: true };
  });
  const reportSave = vi.fn();
  const service = createQuestService({
    guest: () => guest,
    getStats: id => stats[id],
    inventory: () => inventory,
    activeProfileId: () => stats.p ? 'p' : null,
    now: () => now,
    zone: () => 'Europe/Berlin',
    saveStats: save,
    reportSave,
    schedule: (ms, run) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    }
  });
  return {
    service,
    stats,
    save,
    writes,
    persisted,
    reportSave,
    time: (value: number) => {
      now = value;
    }
  };
}

function deferNextSave(f: ReturnType<typeof fixture>): (result: SaveResult) => void {
  let finish!: (result: SaveResult) => void;
  f.save.mockImplementationOnce((id, stats) => {
    const snapshot = structuredClone(stats);
    f.writes.push(snapshot);
    return new Promise(resolve => {
      finish = result => {
        if (result.ok) {
          f.persisted[id] = snapshot;
        }
        resolve(result);
      };
    });
  });
  return result => finish(result);
}
const start: QuestCaptureInput = {
  matchId: 'm1',
  profileId: 'p',
  side: 1,
  rules: {
    mode: 'bot',
    turbo: false,
    setsMode: 3,
    custom: { ...CUSTOM_DEFAULT }
  },
  loadout: {
    color: 'Blau',
    items: ['bumps'],
    ball: 'ball:logo'
  },
  botLevel: 2
};
const result: QuestMatchResult = {
  endKind: 'normal',
  winner: 1,
  setScores: [[15, 9], [10, 15], [10, 15]],
  touches: [1, 30],
  smashes: [0, 5]
};

it.each(['settlement', 'save'] as const)('announces no event gold when the event ends before local %s completes', async stage => {
  const f = fixture();
  const state = f.stats.p!.quests as QuestState;
  const event = weeklyEventAt(initialNow), identity = questEventAt(initialNow)!;
  state.zone = 'America/Los_Angeles';
  const quest = state.weekly.quests.find(q => q.slot === 'V')!;
  Object.assign(quest, { typeId: 'W15', target: 3, progress: 2, receipt: undefined, distinct: [], params: { eventWeek: identity.weekId, eventId: identity.eventId } });
  state.weekly.catalogueVersion = state.weekly.quests.some(q => isRunQuest(q.typeId)) ? 3 : 2;
  f.time(event.endsAt - 1);
  await f.service.activate('p', false);
  f.service.start([{ ...start, rules: eventRuleInputs(event, 'bot'), event: identity }]);
  // Let the start save finish before holding the settlement write.
  await f.service.retry('p');
  const events: QuestCreditEvent[] = [];
  f.service.subscribe(e => { if (e) events.push(e); });
  const finish = stage === 'save' ? deferNextSave(f) : null;
  if (stage === 'settlement') f.time(event.endsAt);
  const settled = f.service.settle(result);
  if (finish) {
    await Promise.resolve();
    await Promise.resolve();
    expect(f.service.view('p').status).toBe('saving');
    f.time(event.endsAt);
    finish({ ok: true });
  }
  await settled;
  expect(f.service.view('p').state?.weekly.quests.find(q => q.id === quest.id)).toMatchObject({ progress: 3, receipt: undefined });
  expect(events.filter(e => e.instanceIds.includes(quest.id))).toEqual([]);
  expect(await f.service.claim('p', quest.id)).toBe(0);
  expect(f.stats.p!.gold).toBe(100);
  f.service.dispose();
});
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
describe('quest runtime persistence', () => {
  it('draws a guest new quests once the clock is right again; an account keeps its boards (#3165)', async () => {
    for (const guest of [true, false]) {
      const f = fixture(false, guest);
      f.time(initialNow + 30 * 86400000);
      await f.service.activate('p');
      f.time(initialNow);
      await f.service.activate('p');
      expect(f.service.view('p').state?.daily.key).toBe(guest ? '2026-11-09' : '2026-12-09');
      f.service.dispose();
    }
  });

  it('does not expose first assignments or capture them before a successful save', async () => {
    const f = fixture(false);
    const finish = deferNextSave(f);
    const activating = f.service.activate('p');
    await Promise.resolve();
    await Promise.resolve();
    expect(f.service.view('p')).toMatchObject({ state: null, status: 'saving' });
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.writes).toHaveLength(1);
    expect(f.persisted.p).toBeUndefined();
    const assignment = f.writes[0]!.quests as QuestState;
    expect(assignment).toMatchObject({ schemaVersion: 1, settlementSequence: 0 });
    expect(assignment.daily.quests).toHaveLength(3);
    expect(assignment.weekly.quests).toHaveLength(5);
    expect([...assignment.daily.quests, ...assignment.weekly.quests].some(q => q.receipt)).toBe(false);
    finish({ ok: true });
    await activating;
    expect(f.service.view('p')).toMatchObject({ status: 'saved', state: assignment });
    expect(f.persisted.p).toEqual({
      ...newProfileStats(),
      gold: 100,
      quests: assignment
    });
    expect(f.save).toHaveBeenCalledTimes(1);
  });
  it('queues an immediate result behind async assignment save and start capture', async () => {
    const f = fixture(false);
    const finish = deferNextSave(f);
    f.service.start([start]);
    const settling = f.service.settle(result);
    await Promise.resolve();
    await Promise.resolve();
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.persisted.p).toBeUndefined();
    expect(f.service.view('p')).toMatchObject({ state: null, status: 'saving' });
    finish({ ok: true });
    await settling;
    expect(f.save).toHaveBeenCalledTimes(2);
    expect(f.writes).toHaveLength(2);
    expect((f.writes[0]!.quests as QuestState).settlementSequence).toBe(0);
    const saved = f.persisted.p!;
    expect(saved.goldEarned).toBeUndefined();
    expect(saved).toMatchObject({
      gold: 100,
      quests: { settlementSequence: 1 }
    });
    expect((saved.quests as QuestState).daily.quests[0]).toMatchObject({
      id: 'p:daily:2026-11-09:A',
      typeId: 'D01',
      progress: 1
    });
    expect((saved.quests as QuestState).daily.quests[0]!.receipt).toBeUndefined();
    expect(saved.quests).toEqual(f.service.view('p').state);
    expect(saved).toEqual(f.stats.p);
    expect((f.writes[0]!.quests as QuestState).daily.quests[0]!.receipt).toBeUndefined();
  });
  it('credits the full captured side totals once and publishes only after durable success', async () => {
    const f = fixture();
    const events: QuestCreditEvent[] = [];
    f.service.subscribe(event => {
      if (event) {
        events.push(event);
      }
    });
    const id = (f.stats.p!.quests as QuestState).daily.quests[0]!.id;
    f.service.start([start]);
    await f.service.settle(result);
    expect(f.stats.p!.gold).toBe(100);
    expect(f.stats.p!.goldEarned).toBeUndefined();
    expect((f.writes.at(-1)?.quests as QuestState).daily.quests[0]).toMatchObject({ progress: 20 });
    expect((f.writes.at(-1)?.quests as QuestState).daily.quests[0]!.receipt).toBeUndefined();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'ready', profileId: 'p', gold: 35, instanceIds: [id, id.replace(/\w$/, 'Z')] });
    expect(await f.service.claim('p', id)).toBe(5);
    expect(f.stats.p!.gold).toBe(105);
    expect(f.stats.p!.goldEarned).toBe(5);
    expect(f.stats.p!.xp).toBe(0);
    expect((f.writes.at(-1)?.quests as QuestState).daily.quests[0]).toMatchObject({ progress: 20, receipt: `quest:${id}` });
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ kind: 'credit', profileId: 'p', gold: 5, instanceIds: [id] });
    await f.service.settle(result);
    expect(await f.service.claim('p', id)).toBe(0);
    expect(f.stats.p!.gold).toBe(105);
    expect(events).toHaveLength(2);
  });
  it('announces a quest turned ready with the same event on the local and the server path', async () => {
    const f = fixture();
    const local: QuestCreditEvent[] = [];
    f.service.subscribe(event => { if (event) local.push(event); });
    const before = structuredClone(f.stats.p!.quests as QuestState);
    f.service.start([start]);
    await f.service.settle(result);
    const after = structuredClone(f.stats.p!.quests as QuestState);
    let shown = before;
    const server = createQuestService({
      getStats: () => undefined, inventory: () => inventory, activeProfileId: () => 'p', now: () => initialNow, zone: () => 'Europe/Berlin',
      saveStats: async () => ({ ok: true }), schedule: () => () => undefined, reportSave: () => undefined, server: () => shown,
    });
    const remote: QuestCreditEvent[] = [];
    server.subscribe(event => { if (event) remote.push(event); });
    server.serverChanged('p');
    shown = after;
    server.serverChanged('p');
    expect(local).toHaveLength(1);
    expect(remote).toEqual(local);
    expect(Object.keys(local[0]!).sort()).toEqual(['gold', 'instanceIds', 'kind', 'profileId', 'typeIds']);
    server.dispose();
  });
  it('retries the latest live balance and never reapplies a credited award', async () => {
    const f = fixture();
    const events: QuestCreditEvent[] = [];
    f.service.subscribe(event => {
      if (event) {
        events.push(event);
      }
    });
    const id = (f.stats.p!.quests as QuestState).daily.quests[0]!.id;
    f.service.start([start]);
    await f.service.settle(result);
    expect(events).toHaveLength(1);
    expect(events[0]!.kind).toBe('ready');
    f.save.mockResolvedValueOnce({ ok: false, reason: 'local' });
    // The claim is applied in memory but not saved: it resolves 0 until the retry saves it.
    expect(await f.service.claim('p', id)).toBe(0);
    expect(f.service.view('p').status).toBe('error');
    expect(events).toHaveLength(1);
    expect(f.stats.p!.gold).toBe(105);
    expect(f.service.view('p').pendingReceiptIds).toHaveLength(1);
    f.stats.p!.gold -= 40;
    f.stats.p!.gold += 7; // later spending and ordinary rewards mutate the live stats
    f.service.abandon();
    await f.service.retry('p');
    expect(f.writes.at(-1)?.gold).toBe(72);
    expect(f.stats.p!.goldEarned).toBe(5);
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ kind: 'credit', profileId: 'p', gold: 5 });
    expect(f.service.view('p').pendingReceiptIds).toEqual([]);
    await f.service.retry('p');
    expect(events).toHaveLength(2);
    expect(await f.service.claim('p', id)).toBe(0);
  });
  it('preserves the snapshot across rollover and settles old quest IDs after a synchronous abandon', async () => {
    const f = fixture();
    const oldId = (f.stats.p!.quests as QuestState).daily.quests[0]!.id;
    const input = structuredClone(start);
    f.service.start([input]);
    input.loadout.color = 'Rot';
    f.time(Date.parse('2026-11-10T12:00:00Z'));
    await f.service.refresh();
    expect(f.service.view('p').state).not.toBeNull();
    const currentIds = f.service.view('p').state!.daily.quests.map(q => q.id);
    const settling = f.service.settle(result);
    f.service.abandon();
    await settling;
    expect(f.stats.p!.gold).toBe(100);
    expect(await f.service.claim('p', oldId)).toBe(0);
    expect(f.stats.p!.gold).toBe(100);
    expect(f.service.view('p').state!.daily.quests.map(q => q.id)).toEqual(currentIds);
    expect(f.service.view('p').state!.daily.quests.every(q => q.progress === 0)).toBe(true);
  });
  it.each(['afk', 'forfeit', 'abandoned'] as const)('does not credit %s results', async (endKind) => {
    const f = fixture();
    f.service.start([start]);
    await f.service.settle({ ...result, endKind });
    expect(f.stats.p!.gold).toBe(100);
    expect(f.service.view('p').state?.daily.quests[0]?.progress).toBe(0);
  });
  it('excludes replay and bot watching, and does not double partial progress on duplicate delivery', async () => {
    const f = fixture();
    f.service.start([start]);
    await f.service.settle({ ...result, replay: true });
    expect(f.service.view('p').state?.daily.quests[0]?.progress).toBe(0);
    f.service.start([{
        ...start,
        matchId: 'm2',
        rules: { ...start.rules, mode: 'bots' }
      }]);
    await f.service.settle(result);
    expect(f.stats.p!.gold).toBe(100);
    f.service.start([{ ...start, matchId: 'm3' }]);
    await f.service.settle({ ...result, setScores: [[15, 9]] });
    await f.service.settle({ ...result, setScores: [[15, 9]] });
    expect(f.service.view('p').state?.daily.quests[0]?.progress).toBe(9);
    expect(f.stats.p!.gold).toBe(100);
  });
  it('drops an old scaled weekly set on load, redraws full weeks and keeps the rest of the save', async () => {
    const f = fixture();
    const old = withOldWeek(board(), 5);
    old.daily.quests[0]!.progress = 7;
    f.stats.p!.quests = JSON.parse(JSON.stringify(old));
    await f.service.activate('p');
    const saved = f.persisted.p!;
    expect(saved.gold).toBe(100);
    const state = saved.quests as QuestState;
    expect(state.daily).toEqual(old.daily);
    expect(state.weekly.key).toBe('2026-11-09');
    expect(state.weekly.quests.map(q => q.gold)).toEqual([100, 100, 100, 150, 150]);
    // A fresh week: nothing counted but the visit of this activation (W01, when the draw holds it), nothing paid.
    expect(state.weekly.quests.every(q => q.progress === (q.typeId === 'W01' ? 1 : 0) && q.receipt === undefined)).toBe(true);
    expect(f.service.view('p').status).toBe('saved');
  });
  it('preserves unsupported payloads and does not initialize over them', async () => {
    const f = fixture();
    const future = { schemaVersion: 999, untouched: ['opaque'] };
    f.stats.p!.quests = future;
    await f.service.activate('p');
    f.service.start([start]);
    await f.service.settle(result);
    expect(f.service.view('p').status).toBe('unsupported');
    expect(f.stats.p!.quests).toBe(future);
    expect(f.save).not.toHaveBeenCalled();
  });
  it('invalidates pending saves and notifications on collection replacement or deletion', async () => {
    const f = fixture();
    const events: QuestCreditEvent[] = [];
    f.service.subscribe(event => {
      if (event) {
        events.push(event);
      }
    });
    let finish!: (value: SaveResult) => void;
    f.save.mockImplementationOnce(() => new Promise(resolve => {
      finish = resolve;
    }));
    f.service.start([start]);
    const settling = f.service.settle(result);
    for (let n = 0; n < 12 && !finish; n++) {
      await Promise.resolve();
    }
    expect(f.stats.p!.gold).toBe(100);
    f.service.replace();
    f.stats.p = { ...newProfileStats(), gold: 12 };
    finish({ ok: true });
    await settling;
    expect(events).toEqual([]);
    expect(f.stats.p.gold).toBe(12);
    expect(f.stats.p.quests).toBeUndefined();
    delete f.stats.p;
    await f.service.retry('p');
    await vi.advanceTimersByTimeAsync(10000);
    expect(f.stats.p).toBeUndefined();
  });
  it('bounds automatic retries and refreshes without manufacturing foreground visits', async () => {
    const f = fixture(false);
    f.save.mockResolvedValue({ ok: false, reason: 'local' });
    await f.service.activate('p');
    expect(f.service.view('p').status).toBe('error');
    await vi.advanceTimersByTimeAsync(30000);
    expect(f.save.mock.calls.length).toBeLessThanOrEqual(6);
    f.save.mockResolvedValue({ ok: true });
    await f.service.activate('p');
    expect(f.service.view('p').status).toBe('saved');
    const count = f.save.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60000);
    expect(f.save.mock.calls.length).toBe(count);
  });
});
it('freezes existing board IDs when a held start save finishes after midnight', async () => {
  const f = fixture();
  const state = f.stats.p!.quests as QuestState;
  Object.assign(state.daily.quests[1]!, {
    typeId: 'D05',
    target: 1,
    progress: 0,
    params: { color: 'Blau' },
    receipt: undefined
  });
  const oldId = state.daily.quests[1]!.id;
  f.time(Date.parse('2026-11-09T22:59:59Z'));
  f.save.mockResolvedValueOnce({ ok: false, reason: 'local' });
  f.service.start([start]);
  await f.service.settle({ ...result, setScores: [[15, 9]] }); // nine points, equipped-colour quest now finished but unpaid
  expect(f.stats.p!.gold).toBe(100);
  let finish!: (value: SaveResult) => void;
  f.save.mockImplementationOnce(() => new Promise(resolve => {
    finish = resolve;
  }));
  f.service.start([{ ...start, matchId: 'held' }]);
  for (let n = 0; n < 12 && !finish; n++) {
    await Promise.resolve();
  }
  expect(finish).toBeTypeOf('function');
  f.time(Date.parse('2026-11-09T23:00:01Z'));
  finish({ ok: true });
  await f.service.settle(result);
  expect(f.stats.p!.gold).toBe(100);
  expect(await f.service.claim('p', oldId)).toBe(0);
  expect(f.stats.p!.gold).toBe(100);
  const current = f.service.view('p').state!;
  expect(current.daily.key).toBe('2026-11-10');
  expect(current.daily.quests.every(q => q.progress === 0)).toBe(true);
});
it('freezes the first activation date when its save finishes after midnight', async () => {
  const f = fixture(false);
  f.time(Date.parse('2026-11-09T22:59:59Z'));
  let finish!: (value: SaveResult) => void;
  f.save.mockImplementationOnce(() => new Promise(resolve => {
    finish = resolve;
  }));
  f.service.start([start]);
  for (let n = 0; n < 12 && !finish; n++) {
    await Promise.resolve();
  }
  expect(finish).toBeTypeOf('function');
  f.time(Date.parse('2026-11-09T23:00:01Z'));
  finish({ ok: true });
  await f.service.settle(result);
  const current = f.service.view('p').state!;
  expect(current.daily.key).toBe('2026-11-10');
  expect(current.daily.quests.every(q => q.progress === 0)).toBe(true);
  expect(current.settlementSequence).toBe(1);
});
it('serializes a new match behind pending credit without reusing its settlement sequence', async () => {
  const f = fixture();
  const state = f.stats.p!.quests as QuestState;
  Object.assign(state.daily.quests[1]!, {
    typeId: 'D05',
    target: 1,
    progress: 0,
    params: { color: 'Blau' },
    receipt: undefined
  });
  const ids = [state.daily.quests[0]!.id, state.daily.quests[1]!.id];
  const events: QuestCreditEvent[] = [];
  f.service.subscribe(event => {
    if (event) {
      events.push(event);
    }
  });
  f.save.mockResolvedValue({ ok: false, reason: 'local' });
  const first = f.service.start([start]);
  expect(first).toBeUndefined();
  const settling = f.service.settle({ ...result, setScores: [[15, 9]] });
  f.service.start([{ ...start, matchId: 'second' }]);
  const second = f.service.settle({ ...result, setScores: [[15, 9]] });
  f.service.start([{ ...start, matchId: 'third' }]);
  const third = f.service.settle({ ...result, setScores: [[15, 9]] });
  await Promise.all([settling, second, third]);
  expect(f.stats.p!.gold).toBe(100);
  expect((f.stats.p!.quests as QuestState).settlementSequence).toBe(3);
  expect(f.service.view('p').pendingReceiptIds).toEqual([]);
  expect(events).toEqual([]);
  f.save.mockResolvedValue({ ok: true });
  await f.service.retry('p');
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ kind: 'ready', gold: 45 });
  expect(f.save.mock.calls.at(-1)![1].gold).toBe(100);
  const paid = [await f.service.claim('p', ids[0]!), await f.service.claim('p', ids[1]!)];
  expect(paid[0]! + paid[1]!).toBe(15);
  expect(f.save.mock.calls.at(-1)![1].gold).toBe(115);
  expect(events.filter(e => e.kind === 'credit').reduce((n, e) => n + e.gold, 0)).toBe(15);
});
it('quarantines a valid board transplanted from another profile', async () => {
  const f = fixture();
  const original = board();
  f.stats.other = {
    ...newProfileStats(),
    gold: 10,
    quests: original
  };
  await f.service.activate('other');
  f.service.start([{ ...start, profileId: 'other' }]);
  await f.service.settle(result);
  expect(f.service.view('other').status).toBe('unsupported');
  expect(f.stats.other.quests).toBe(original);
  expect(f.stats.other.gold).toBe(10);
  expect(f.save).not.toHaveBeenCalled();
});
it('does not resurrect deleted stats or publish a pending credit after deletion', async () => {
  const f = fixture();
  const events: QuestCreditEvent[] = [];
  f.service.subscribe(event => {
    if (event) {
      events.push(event);
    }
  });
  let finish!: (value: SaveResult) => void;
  f.save.mockImplementationOnce(() => new Promise(resolve => {
    finish = resolve;
  }));
  f.service.start([start]);
  const settling = f.service.settle(result);
  for (let n = 0; n < 12 && !finish; n++) {
    await Promise.resolve();
  }
  expect(f.stats.p!.gold).toBe(100);
  delete f.stats.p;
  finish({ ok: true });
  await settling;
  await f.service.retry('p');
  await vi.advanceTimersByTimeAsync(10000);
  expect(f.stats.p).toBeUndefined();
  expect(events).toEqual([]);
  expect(f.save).toHaveBeenCalledTimes(1);
});
it('takes logical cosmetics before caller changes and preserves side distinction in local slots', async () => {
  const f = fixture();
  const state = f.stats.p!.quests as QuestState;
  state.daily.quests[0]!.progress = state.daily.quests[0]!.target;
  state.daily.quests[0]!.receipt = `quest:${state.daily.quests[0]!.id}`;
  Object.assign(state.daily.quests[1]!, {
    typeId: 'D06',
    target: 1,
    progress: 0,
    params: { item: 'bumps' },
    receipt: undefined
  });
  const events: QuestCreditEvent[] = [];
  f.service.subscribe(event => {
    if (event) {
      events.push(event);
    }
  });
  const input = structuredClone(start);
  f.service.start([input, { ...input, side: 0 }]);
  input.loadout.items = [];
  await f.service.settle(result);
  expect(f.stats.p!.gold).toBe(100);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ kind: 'ready', gold: 40 });
  let paid = 0;
  for (const id of events[0]!.instanceIds) {
    paid += await f.service.claim('p', id);
  }
  expect(paid).toBe(40);
  expect(f.stats.p!.gold).toBe(140);
  expect((f.stats.p!.quests as QuestState).settlementSequence).toBe(1);
});
it('never credits a match whose initial assignment save failed, including after retry', async () => {
  const f = fixture(false);
  f.save.mockResolvedValue({ ok: false, reason: 'local' });
  f.service.start([start]);
  await f.service.settle(result);
  expect(f.service.view('p')).toMatchObject({ state: null, status: 'error' });
  expect((f.stats.p!.quests as QuestState).settlementSequence).toBe(0);
  expect(f.stats.p!.gold).toBe(100);
  f.save.mockResolvedValue({ ok: true });
  await f.service.retry('p');
  await f.service.settle(result);
  expect(f.stats.p!.gold).toBe(100);
  expect((f.stats.p!.quests as QuestState).settlementSequence).toBe(0);
});
it('counts foreground visits but timer refresh never creates another visit or rerolls', async () => {
  const f = fixture();
  const state = f.stats.p!.quests as QuestState;
  Object.assign(state.weekly.quests[0]!, {
    typeId: 'W01',
    target: 3,
    gold: 100,
    progress: 0,
    params: {},
    distinct: [],
    receipt: undefined
  });
  await f.service.activate('p');
  expect(f.service.view('p').state!.weekly.quests[0]!.progress).toBe(1);
  f.time(initialNow + 86400000);
  await vi.advanceTimersByTimeAsync(60000);
  expect(f.service.view('p').state!.weekly.quests[0]!.progress).toBe(1);
  const assigned = f.service.view('p').state!.daily.quests.map(q => q.id);
  await f.service.activate('p');
  expect(f.service.view('p').state!.weekly.quests[0]!.progress).toBe(2);
  expect(f.service.view('p').state!.daily.quests.map(q => q.id)).toEqual(assigned);
});

it('goes on from the quests another tab saved, also for a match that already runs (#3151)', async () => {
  const f = fixture();
  await f.service.activate('p');
  f.service.start([start]);
  await vi.waitFor(() => expect(f.service.view('p').status).toBe('saved'));
  const newer = structuredClone(f.stats.p!.quests) as QuestState;
  newer.daily.quests[0]!.progress = 7;
  f.stats.p!.quests = newer;   // a save took in the other tab's quests
  expect(f.service.view('p').state!.daily.quests[0]!.progress).toBe(7);
  await f.service.settle(result);
  const after = (f.persisted.p!.quests as QuestState).daily.quests[0]!.progress;
  expect(after).toBeGreaterThan(7);
  f.service.dispose();
});
