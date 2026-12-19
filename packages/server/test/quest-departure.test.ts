import { describe, expect, it } from 'vitest';
import type { VerifiedResult } from '@wobble/shared';
import type { StoredTicket } from '../src/match-store';
import { questCreditOf, questResultOf, type QuestDocs } from '../src/quest-ledger';
import { activateQuests } from '../../../src/profile/quest-model';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import type { QuestState } from '../../../src/config/quests';
import { ok, ticket } from './quest-ledger-contract';
import { ZONE } from './quest-fixtures';

// #2411: an online departure counts points, sets and smashes toward quests for both seats; no match played, none won.
const AT = Date.UTC(2026, 10, 11, 12), PID = 'dep-profile';
const docs: QuestDocs = { zone: ZONE, inventory: { colors: [], items: [], balls: [] } };
const { touches: _touches, ...base } = (ok('t1', 'online') as { result: VerifiedResult }).result;   // a departure result carries no touches
/** Set 1 finished 15:11 for seat 0, set 2 open at 6:9. */
const departure = (over: Partial<VerifiedResult> = {}): VerifiedResult => ({ ...base, ending: 'departure', winner: 0, score: [6, 9], sets: [1, 0], setScores: [[15, 11]], smashes: [4, 2], ...over });

describe('questResultOf for a departure', () => {
  it('reads the open set, and 0-0 during a set break', () => {
    expect(questResultOf(departure())).toMatchObject({ endKind: 'giveup', open: [6, 9], setScores: [[15, 11]], touches: [0, 0], smashes: [4, 2] });
    expect(questResultOf(departure({ score: [15, 11] }))).toMatchObject({ endKind: 'giveup', open: [0, 0] });
  });
  it('leaves an AFK end without quests', () => {
    expect(questResultOf(departure({ ending: 'afk' }))).toMatchObject({ endKind: 'afk' });
  });
});

/** The quest `typeId` made a target-200 quest with nothing counted yet. */
function board(typeId: 'D01' | 'D02' | 'D09' | 'D10' | 'D11'): { state: QuestState; id: string } {
  const state = activateQuests(undefined, { profileId: PID, now: AT, zone: ZONE, intentional: false, inventory: docs.inventory }).state;
  const def = questDefinition(typeId)!;
  const q = state.daily.quests.find(x => x.slot === def.slot)!;
  Object.assign(q, { typeId, target: 200, gold: def.gold, progress: 0, distinct: [], params: {} });
  return { state, id: q.id };
}
function credited(state: QuestState, id: string, side: 0 | 1): number {
  const t = { ...ticket('t1', 'online', PID, AT), opponentProfileId: PID, opponentDeclared: ticket('t1', 'online', PID, AT).declared } as unknown as StoredTicket;
  const after = questCreditOf(structuredClone(state), t, side, departure(), docs, AT + 1000)!.state;
  return [...after.daily.quests, ...after.weekly.quests].find(q => q.id === id)!.progress;
}

describe('server credit of a departure', () => {
  it('counts the points played for both seats', () => {
    const { state, id } = board('D02');
    expect(credited(state, id, 0)).toBe(15 + 6);
    expect(credited(state, id, 1)).toBe(11 + 9);
  });
  it('counts the won sets (a sets goal) and the smashes (a smashes goal) for each seat', () => {
    const sets = board('D10'), smashes = board('D11');
    expect([credited(sets.state, sets.id, 0), credited(sets.state, sets.id, 1)]).toEqual([1, 0]);
    expect([credited(smashes.state, smashes.id, 0), credited(smashes.state, smashes.id, 1)]).toEqual([4, 2]);
  });
  it('counts no match played and no win for either seat', () => {
    for (const type of ['D01', 'D09'] as const) {
      const { state, id } = board(type);
      expect(credited(state, id, 0), type).toBe(0);
      expect(credited(state, id, 1), type).toBe(0);
    }
  });
});
