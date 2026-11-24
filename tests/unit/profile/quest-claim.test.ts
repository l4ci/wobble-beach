import { describe, expect, it } from 'vitest';
import { activateQuests, captureQuestMatch, claimQuest, settleQuestMatch } from '../../../src/profile/quest-model';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { parseQuestState } from '../../../src/storage/quest-codec';
import type { QuestMatchResult, QuestState } from '../../../src/config/quests';

// #1408: the client pays quest gold at the claim press; the server ledger keeps paying at completion (the default).
const input = {
  profileId: 'alice', now: 1794826800000, zone: 'Europe/Berlin', inventory: { colors: ['Blau'], items: ['bumps'], balls: ['ball:logo'] },
};
const DAY = 86400000;
const matchInput = {
  matchId: 'game-1', profileId: 'alice', side: 1 as const,
  rules: { mode: 'bot' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } },
  loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: 1,
};
const outcome: QuestMatchResult = {
  endKind: 'normal', setScores: [[15, 12], [10, 15], [13, 15]], winner: 1, touches: [0, 50], smashes: [0, 10],
};
/** A board with one daily quest of 10 touches worth 5 gold, so one match finishes it. */
function board(): QuestState {
  const state = activateQuests(undefined, input).state;
  state.daily.quests = [{ id: 'alice:q', typeId: 'D02', slot: 'A', target: 10, gold: 5, progress: 0, distinct: [], params: {} }];
  state.weekly.quests = [];
  return state;
}
const finished = (): QuestState => settleQuestMatch(board(), captureQuestMatch(board(), matchInput), outcome, { claim: true }).state;

describe('quest gold at the claim (#1408)', () => {
  it('finishes a quest in a match without paying or setting a receipt', () => {
    const state = board();
    const settled = settleQuestMatch(state, captureQuestMatch(state, matchInput), outcome, { claim: true });
    expect(settled.state.daily.quests[0]!.progress).toBe(10);
    expect(settled.state.daily.quests[0]!.receipt).toBeUndefined();
    expect(settled.gold).toBe(0);
  });

  it('saves and loads a finished quest that waits for its claim', () => {
    // A full board from the catalogue, so only the missing receipt is new to the codec.
    const done = activateQuests(undefined, input).state, q = done.daily.quests[0]!;
    q.progress = q.target;
    expect(parseQuestState(JSON.parse(JSON.stringify(done)))).toEqual(done);
  });

  it('keeps paying at completion without the option, as the server ledger does', () => {
    const state = board();
    const settled = settleQuestMatch(state, captureQuestMatch(state, matchInput), outcome);
    expect(settled.gold).toBe(5);
    expect(settled.state.daily.quests[0]!.receipt).toBe('quest:alice:q');
  });

  it('pays a finished quest once on the claim and never again', () => {
    const done = finished();
    const first = claimQuest(done, 'alice:q', input.now);
    expect(first.gold).toBe(5);
    expect(first.state.daily.quests[0]!.receipt).toBe('quest:alice:q');
    expect(done.daily.quests[0]!.receipt).toBeUndefined();
    expect(claimQuest(first.state, 'alice:q', input.now)).toEqual({ state: first.state, gold: 0 });
  });

  it('pays nothing for an unfinished or unknown quest', () => {
    const state = board();
    expect(claimQuest(state, 'alice:q', input.now).gold).toBe(0);
    expect(claimQuest(finished(), 'alice:other', input.now).gold).toBe(0);
  });

  it('pays nothing once the period of the quest has reset', () => {
    const done = finished();
    const late = claimQuest(done, 'alice:q', input.now + DAY);
    expect(late.gold).toBe(0);
    expect(late.state.daily.quests[0]!.receipt).toBeUndefined();
  });

  it('pays nothing for a quest of an archived period that a match finished across the reset', () => {
    const state = board();
    const capture = captureQuestMatch(state, matchInput);
    const next = activateQuests(state, { ...input, now: input.now + DAY, inFlightInstanceIds: capture.instanceIds }).state;
    const settled = settleQuestMatch(next, capture, outcome, { claim: true }).state;
    expect(settled.archived[0]!.quests[0]!.progress).toBe(10);
    expect(claimQuest(settled, 'alice:q', input.now + DAY).gold).toBe(0);
  });

  it('counts a visit day for W01 without paying at its target', () => {
    const state = activateQuests(undefined, input).state;
    state.weekly.quests = [{ id: 'alice:w', typeId: 'W01', slot: 'S', target: 1, gold: 100, progress: 0, distinct: [], params: {} }];
    const visited = activateQuests(state, { ...input, intentional: true }, { claim: true });
    expect(visited.gold).toBe(0);
    expect(visited.state.weekly.quests[0]!.progress).toBe(1);
    expect(visited.state.weekly.quests[0]!.receipt).toBeUndefined();
    expect(claimQuest(visited.state, 'alice:w', input.now).gold).toBe(100);
  });
});
