import { describe, expect, it } from 'vitest';
import type { StoredTicket } from '../src/match-store';
import { questCreditOf, type QuestDocs } from '../src/quest-ledger';
import { activateQuests } from '../../../src/profile/quest-model';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import { CUSTOM_CHOICES, CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { QuestState } from '../../../src/config/quests';
import { ok, ticket } from './quest-ledger-contract';
import { ZONE } from './quest-fixtures';

/**
 * #2587: the daily and the weekly points quest count the points of each Custom match. The server settles with the client's own
 * rule (`questEligible` through `settleQuestMatch`), so one matrix over every Custom value decides both sides: the points a
 * ticket credits are the points the client's rule counts. The same matrix runs on the client in tests/unit/profile/quest-progress.test.ts.
 */
const AT = Date.UTC(2026, 10, 11, 12), PID = 'points-profile';
const docs: QuestDocs = { zone: ZONE, inventory: { colors: [], items: [], balls: [] } };
/** The verified result of `ok('t1')`: the seat scores 15 points. */
const SCORED = 15;

/** The board a profile holds at AT, its `typeId` quest turned into a points quest with nothing counted yet. */
function board(typeId: 'D02' | 'W07'): { state: QuestState; id: string } {
  const state = activateQuests(undefined, { profileId: PID, now: AT, zone: ZONE, intentional: false, inventory: docs.inventory }).state;
  const def = questDefinition(typeId)!, period = typeId === 'D02' ? state.daily : state.weekly;
  const q = period.quests.find(x => x.slot === def.slot)!;
  Object.assign(q, { typeId, target: 200, gold: def.gold, progress: 0, distinct: [], params: {} });
  return { state, id: q.id };
}

/** The points a verified ticket of `mode` credits the quest `id` when played with these Custom values. */
function credited(state: QuestState, id: string, mode: 'bot' | '2p' | 'bots', rules: Partial<typeof CUSTOM_DEFAULT>): number {
  const base = ticket('t1', 'bot', PID, AT);
  const t = { ...base, opponentProfileId: null, opponentDeclared: null, mode, rules: { ...base.rules, mode, custom: { ...CUSTOM_DEFAULT, ...rules } } } as unknown as StoredTicket;
  const after = questCreditOf(structuredClone(state), t, 0, (ok('t1') as { result: Parameters<typeof questCreditOf>[3] }).result, docs, AT + 1000)!.state;
  return [...after.daily.quests, ...after.weekly.quests].find(q => q.id === id)!.progress;
}

describe.each(['D02', 'W07'] as const)('server credit of the points quest %s (#2587)', typeId => {
  it('credits the scored points for every Custom choice of every rule', () => {
    const { state, id } = board(typeId);
    for (const [rule, values] of Object.entries(CUSTOM_CHOICES) as [keyof typeof CUSTOM_DEFAULT, readonly unknown[]][])
      for (const value of values) expect(credited(state, id, 'bot', { on: true, [rule]: value }), `${rule}=${String(value)}`).toBe(SCORED);
  });

  it('credits sets to fewer than 15 points, any gravity (also the retired 0.55) and several rules at once', () => {
    const { state, id } = board(typeId);
    for (const rules of [{ points: 5 }, { points: 10, sets: 3 }, { gravity: 1.4 }, { gravity: 0.55 }, { gravity: 0.7, points: 7, speed: 1.5, net: 0.7, jump: 1.6, catchup: true }])
      expect(credited(state, id, '2p', { on: true, ...rules }), JSON.stringify(rules)).toBe(SCORED);
  });

  it('credits a match with Custom off as before and none of Bot vs Bot', () => {
    const { state, id } = board(typeId);
    expect(credited(state, id, 'bot', {})).toBe(SCORED);
    expect(credited(state, id, 'bots', {})).toBe(0);
    expect(credited(state, id, 'bots', { on: true, gravity: 1.4 })).toBe(0);
  });
});

it('another quest keeps its Custom rule on the server: the daily match quest ignores a gravity match (AC-5)', () => {
  const { state } = board('D02');
  const d03 = state.daily.quests.find(q => q.typeId === 'D03');
  const base = ticket('t1', 'bot', PID, AT);
  const t = { ...base, opponentProfileId: null, opponentDeclared: null, rules: { ...base.rules, custom: { ...CUSTOM_DEFAULT, on: true, gravity: 1.4 } } } as unknown as StoredTicket;
  const after = questCreditOf(structuredClone(state), t, 0, (ok('t1') as { result: Parameters<typeof questCreditOf>[3] }).result, docs, AT + 1000)!.state;
  // The touches quest D03 (when drawn) and the sets quests count nothing; the match quest rows of the board stay at their progress.
  for (const q of after.daily.quests.filter(x => ['D01', 'D03', 'D09', 'D10', 'D11'].includes(x.typeId))) expect(q.progress, q.typeId).toBe(0);
  expect(d03 === undefined || d03.progress === 0).toBe(true);
});
