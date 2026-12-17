import { describe, expect, it } from 'vitest';
import type { StoredTicket } from '../src/match-store';
import { decideQuestClaim, questCreditOf, type QuestDocs } from '../src/quest-ledger';
import { activateQuests } from '../../../src/profile/quest-model';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import type { QuestState } from '../../../src/config/quests';
import { ok, ticket } from './quest-ledger-contract';
import { ZONE } from './quest-fixtures';

/**
 * #2492: the server keeps its quest_state row as drawn and `pg-quest-ledger` reads it back without `parseQuestState`, so a
 * Moon quest (D14, W10) drawn before the change still names gravity 0.55 while the ticket of a current client plays 0.7, and the
 * other way round for a released client against a row drawn at 0.7. Both count as the same Moon choice; 1.4 never does.
 */
const AT = Date.UTC(2026, 10, 11, 12), PID = 'moon-profile';
const docs: QuestDocs = { zone: ZONE, inventory: { colors: [], items: [], balls: [] } };

/** The board a profile holds at AT, its `typeId` quest turned into a Moon quest one win short of its target at gravity `named`. */
function board(typeId: 'D14' | 'W10', named: number): { state: QuestState; id: string } {
  const state = activateQuests(undefined, { profileId: PID, now: AT, zone: ZONE, intentional: false, inventory: docs.inventory }).state;
  const def = questDefinition(typeId)!, period = typeId === 'D14' ? state.daily : state.weekly;
  const q = period.quests.find(x => x.slot === def.slot)!;
  Object.assign(q, { typeId, target: def.targets[0], gold: def.gold, progress: def.targets[0]! - 1, distinct: [], params: { rule: 'gravity', value: named } });
  return { state, id: q.id };
}

/** A verified bot ticket of the profile played with Custom rules at `gravity`. */
function credit(state: QuestState, gravity: number): QuestState {
  const t = { ...ticket('t1', 'bot', PID, AT), opponentProfileId: null, opponentDeclared: null, rules: { ...ticket('t1', 'bot', PID, AT).rules, custom: { ...ticket('t1', 'bot', PID, AT).rules.custom, on: true, gravity } } } as unknown as StoredTicket;
  const outcome = ok('t1');
  return questCreditOf(state, t, 0, (outcome as { result: Parameters<typeof questCreditOf>[3] }).result, docs, AT + 1000)!.state;
}
const claim = (state: QuestState, id: string) =>
  decideQuestClaim({ profileId: PID, questId: id, requestId: 'r', at: AT + 2000 }, { prior: null, holdsProfile: true, state, booked: false }).result.kind;

describe.each(['D14', 'W10'] as const)('Moon quest %s across the gravity change (#2492)', typeId => {
  it.each([[0.55, 0.7, 'a row drawn before the change, a current client'], [0.7, 0.55, 'a row drawn after it, a released client']])(
    'named %s, played %s (%s): progress counts and the claim books', (named, played) => {
      const { state, id } = board(typeId, named);
      const after = credit(state, played);
      expect(claim(after, id)).toBe('ok');
    });
  it('does not count Jupiter gravity, a Custom-off match or fewer than 15 points', () => {
    const { state, id } = board(typeId, 0.55);
    expect(claim(credit(state, 1.4), id)).toBe('unfinished');
    expect(claim(credit(state, 1), id)).toBe('unfinished');
  });
});
