import { describe, expect, it } from 'vitest';
import { QUEST_CATALOGUE, QUEST_MODIFIERS } from '../../../src/profile/quest-catalogue';
import { questIncrement } from '../../../src/profile/quest-progress';
import { QUEST_MODES, questModeRules } from '../../../src/profile/quest-modes';
import { CUSTOM_DEFAULT, type GameMode } from '../../../src/config/rules';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult } from '../../../src/config/quests';

const result: QuestMatchResult = { endKind: 'normal', setScores: [[15, 12], [10, 15], [13, 15]], winner: 1, touches: [1, 35], smashes: [0, 6] };

function instance(id: QuestInstance['typeId']): QuestInstance {
  const def = QUEST_CATALOGUE.find(d => d.id === id)!;
  const q: QuestInstance = { id: 'q', typeId: id, slot: def.slot, target: 99, gold: def.gold, progress: 0, distinct: [], params: { color: 'Blau', item: 'bumps', ball: 'ball:logo', botLevel: 1 } };
  if (def.family === 'custom') {
    const [rule, value] = QUEST_MODIFIERS[Number(id.slice(1)) - (id[0] === 'D' ? 13 : 9)]!;
    q.params.rule = rule;
    q.params.value = value;
  }
  return q;
}

/** A finished match through the real progress rules; Custom rules are set the way a player would set them. */
function counts(q: QuestInstance, mode: GameMode, custom: 'off' | 'low' | 'ok' | 'blocked'): boolean {
  const rules = { ...CUSTOM_DEFAULT, on: custom !== 'off', sets: 3, speed: 1.25, points: custom === 'low' ? 10 : 15, gravity: custom === 'blocked' ? 1.4 : 1 };
  if (q.params.rule) rules[q.params.rule] = q.params.value!;
  const match: QuestMatchCapture = {
    matchId: 'm', profileId: 'p', side: 1, sequence: 1, instanceIds: [],
    rules: { mode, turbo: true, setsMode: 3, custom: rules },
    loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: 1,
  };
  return questIncrement(q, match, result) !== 0;
}

const STANDARD = { crossed: ['bots'], custom: 'mild' } as const;   // #1946: mild Custom rules count
const ANY = { crossed: ['bots'], custom: 'any' } as const;   // #2587: the points quests count each Custom match
const GUARDED = { crossed: ['bots'], custom: 'min-points' } as const;
const BOT = { crossed: ['2p', 'tournament', 'online', 'bots'], custom: 'min-points' } as const;
const CUSTOM = { crossed: ['bots'], custom: 'required' } as const;   // #1667: a Custom tournament counts as a Custom 2 Players match
/** Written out per quest on purpose: the expectation must not be computed the way quest-modes.ts computes it. */
const EXPECTED: Record<string, { crossed: readonly string[]; custom: string }> = {
  D01: STANDARD, D02: ANY, D03: STANDARD, D04: BOT, D05: GUARDED, D06: GUARDED, D07: GUARDED, D08: STANDARD,
  D09: STANDARD, D10: STANDARD, D11: STANDARD, D12: STANDARD,
  D13: CUSTOM, D14: CUSTOM, D15: CUSTOM, D16: CUSTOM, D17: CUSTOM, D18: CUSTOM,
  W02: GUARDED, W03: BOT, W04: BOT, W05: STANDARD, W06: STANDARD, W07: ANY, W08: STANDARD,
  W09: CUSTOM, W10: CUSTOM, W11: CUSTOM, W12: CUSTOM, W13: CUSTOM, W14: CUSTOM,
};

/** The Bonus Run (#3099), written out for the same reason; every quest not named here counts in each of its matches. */
const RUN: Record<string, string> = {
  D01: 'one-match', D05: 'one-match', D06: 'one-match', D07: 'one-match', W04: 'one-match', W05: 'one-match', D09: 'one-win', D10: 'one-win', W06: 'one-win', W08: 'one-win',
  ...Object.fromEntries(['D08', 'D12', 'D13', 'D14', 'D15', 'D16', 'D17', 'D18', 'W09', 'W10', 'W11', 'W12', 'W13', 'W14'].map(id => [id, 'crossed'])),
};

describe('quest help rules follow the progress rules', () => {
  // W01 counts in no game, W15 only in the matches of its event (#1586, tests/unit/profile/quest-event.test.ts), a run quest only in a
  // Bonus Run (#3100, tests/unit/profile/quest-run-types.test.ts): they list nothing.
  it.each(QUEST_CATALOGUE.filter(d => d.id !== 'W01' && d.id !== 'W15' && d.restriction !== 'run'))('$id crosses exactly the modes where no match counts', def => {
    const q = instance(def.id);
    const crossed = QUEST_MODES.filter(mode => !(['off', 'low', 'ok'] as const).some(custom => counts(q, mode, custom)));
    expect(questModeRules(q).crossed).toEqual(crossed);
  });

  it.each(Object.entries(EXPECTED))('%s has the rules the maintainer approved', (id, expected) => {
    expect(questModeRules(instance(id as QuestInstance['typeId']))).toEqual({ ...expected, run: RUN[id] ?? 'any' });
  });

  it('describes its Custom rules behaviour as the progress rules apply it', () => {
    for (const def of QUEST_CATALOGUE.filter(d => d.id !== 'W01' && d.id !== 'W15' && d.restriction !== 'run')) {
      const q = instance(def.id);
      const any = (custom: 'off' | 'low' | 'ok' | 'blocked') => (['bot', '2p', 'online'] as const).some(mode => counts(q, mode, custom));
      const kind = questModeRules(q).custom;
      // Each kind is a claim about real matches, checked through questIncrement: [off, low, ok, blocked].
      const claim = { crossed: [true, false, false, false], 'min-points': [true, false, true, true], mild: [true, false, true, false], required: [false, false, true, true], any: [true, true, true, true], none: [] }[kind];
      expect(kind === 'none' ? [] : [any('off'), any('low'), any('ok'), any('blocked')]).toEqual(claim);
    }
  });

  it('W01 counts in no game and lists nothing', () => {
    const q = instance('W01');
    expect(QUEST_MODES.some(mode => (['off', 'low', 'ok'] as const).some(custom => counts(q, mode, custom)))).toBe(false);
    expect(questModeRules(q)).toEqual({ crossed: [], custom: 'none', run: 'none' });
  });

  it('W15 counts in no ordinary game and lists nothing: its help names its event and modes itself (#1586)', () => {
    const q = instance('W15');
    expect(QUEST_MODES.some(mode => (['off', 'low', 'ok'] as const).some(custom => counts(q, mode, custom)))).toBe(false);
    expect(questModeRules(q)).toEqual({ crossed: [], custom: 'none', run: 'none' });
  });

  it('pins the known rule differences', () => {
    // Bot quests count with Custom rules from 15 points, D04 checks the bot level, D08 needs Turbo, D12 needs Best-of-3 (#1946: also through Custom sets).
    expect(questModeRules(instance('D04'))).toEqual({ crossed: ['2p', 'tournament', 'online', 'bots'], custom: 'min-points', run: 'any' });
    expect(questModeRules(instance('D08'))).toEqual({ crossed: ['bots'], custom: 'mild', run: 'crossed' });   // #1946: Custom speed 1.25 is Turbo
    expect(questModeRules(instance('D12'))).toEqual({ crossed: ['bots'], custom: 'mild', run: 'crossed' });
    expect(questModeRules(instance('W09'))).toEqual({ crossed: ['bots'], custom: 'required', run: 'crossed' });
    expect(Object.keys(EXPECTED)).toHaveLength(QUEST_CATALOGUE.length - 6);
  });
});
