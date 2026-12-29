import { describe, expect, it } from 'vitest';
import { QUEST_CATALOGUE, QUEST_MODIFIERS } from '../../../src/profile/quest-catalogue';
import { questEligible, questIncrement } from '../../../src/profile/quest-progress';
import { CUSTOM_CHOICES, CUSTOM_DEFAULT } from '../../../src/config/rules';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { careerRuleInputs } from '../../../src/profile/career';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult } from '../../../src/config/quests';
const capture: QuestMatchCapture = {
  matchId: 'm', profileId: 'p', side: 1, sequence: 1, instanceIds: [], rules: {
    mode: 'bot', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT }
  }, loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: 1
};
const result: QuestMatchResult = {
  endKind: 'normal', setScores: [[15, 12], [10, 15], [13, 15]], winner: 1, touches: [1, 35], smashes: [0, 6]
};
describe('per-row counting contract', () => {
  // W15 counts only a match its event admitted: tests/unit/profile/quest-event.test.ts (#1586); a run quest only in a Bonus Run: quest-run-types.test.ts (#3100).
  it.each(QUEST_CATALOGUE.filter(d => d.id !== 'W01' && d.id !== 'W15' && d.restriction !== 'run'))('$id counts its own normal scored end only', def => {
    const q: QuestInstance = {
      id: 'q', typeId: def.id, slot: def.slot, target: 99, gold: def.gold, progress: 0, distinct: [], params: {
        color: 'Blau', item: 'bumps', ball: 'ball:logo', botLevel: 1
      }
    };
    const m = { ...capture, rules: { ...capture.rules, custom: { ...CUSTOM_DEFAULT } } };
    if (def.family === 'custom') {
      const [rule, value] = QUEST_MODIFIERS[Number(def.id.slice(1)) - (def.id[0] === 'D' ? 13 : 9)]!;
      q.params.rule = rule;
      q.params.value = value;
      m.rules.custom.on = true;
      m.rules.custom[rule] = value;
    }
    expect(questIncrement(q, m, result)).not.toBe(0);
    for (const endKind of ['afk', 'forfeit', 'abandoned'] as const)
      expect(questIncrement(q, m, { ...result, endKind })).toBe(0);
    expect(questIncrement(q, m, { ...result, replay: true })).toBe(0);
    expect(questIncrement(q, { ...m, rules: { ...m.rules, mode: 'bots' } }, result)).toBe(0);
    if (def.restriction === 'guarded' || def.restriction === 'custom')
      for (const points of [5, 10])
        expect(questIncrement(q, { ...m, rules: { ...m.rules, custom: { ...m.rules.custom, on: true, points } } }, result)).toBe(0);
    if (def.restriction === 'guarded')
      expect(questIncrement(q, { ...m, rules: { ...m.rules, custom: { ...m.rules.custom, on: true, points: 15 } } }, result)).not.toBe(0);
    if (def.family === 'custom') {
      const rule = q.params.rule!;
      expect(questIncrement(q, { ...m, rules: { ...m.rules, custom: { ...m.rules.custom, [rule]: 999 } } }, result)).toBe(0);
    }
    if (def.restriction === 'standard') {
      // #1946: mild Custom rules count (speed 1.25 is Turbo for D08); a blocked rule never does.
      expect(questIncrement(q, { ...m, rules: { ...m.rules, custom: { ...m.rules.custom, on: true, sets: 3, speed: 1.25 } } }, result)).not.toBe(0);
      expect(questIncrement(q, { ...m, rules: { ...m.rules, custom: { ...m.rules.custom, on: true, gravity: 1.4 } } }, result)).toBe(0);
    }
  });
  it('counts all sets and the captured side', () => {
    const q: QuestInstance = {
      id: 'q', typeId: 'D02', slot: 'A', target: 50, gold: 5, progress: 0, distinct: [], params: {}
    };
    expect(questIncrement(q, capture, result)).toBe(42);
    expect(questIncrement({ ...q, typeId: 'D10' }, capture, result)).toBe(2);
  });
});

describe('questEligible', () => {
  const q = (typeId: QuestInstance['typeId'], params: QuestInstance['params'] = {}): QuestInstance => ({ id: 'q', typeId, slot: 'A', target: 5, gold: 5, progress: 0, distinct: [], params });
  const inMode = (mode: QuestMatchCapture['rules']['mode'], custom: Partial<typeof CUSTOM_DEFAULT> = {}): QuestMatchCapture => ({ ...capture, rules: { ...capture.rules, mode, custom: { ...CUSTOM_DEFAULT, ...custom } } });

  it('a standard quest counts in every mode but Bot vs Bot, and with Custom rules only when they are mild', () => {
    for (const mode of ['bot', '2p', 'tournament', 'online'] as const) expect(questEligible(q('D01'), inMode(mode))).toBe(true);
    expect(questEligible(q('D01'), inMode('bots'))).toBe(false);
    expect(questEligible(q('D01'), inMode('2p', { on: true, points: 21 }))).toBe(true);
    expect(questEligible(q('D01'), inMode('2p', { on: true, points: 21, gravity: 1.4 }))).toBe(false);
  });

  it('a bot quest counts only against a bot, from 15 points with Custom rules, and D04 checks the level', () => {
    expect(questEligible(q('W04'), inMode('bot'))).toBe(true);
    for (const mode of ['2p', 'tournament', 'online', 'bots'] as const) expect(questEligible(q('W04'), inMode(mode))).toBe(false);
    expect(questEligible(q('W04'), inMode('bot', { on: true, points: 10 }))).toBe(false);
    expect(questEligible(q('W04'), inMode('bot', { on: true, points: 15 }))).toBe(true);
    expect(questEligible(q('D04', { botLevel: 1 }), inMode('bot'))).toBe(true);
    expect(questEligible(q('D04', { botLevel: 2 }), inMode('bot'))).toBe(false);
  });

  it('D08 needs Turbo, D12 needs Best-of-3 and a custom quest needs its modifier', () => {
    expect(questEligible(q('D08'), { ...capture, rules: { ...capture.rules, turbo: false } })).toBe(false);
    expect(questEligible(q('D12'), { ...capture, rules: { ...capture.rules, setsMode: 1 } })).toBe(false);
    const jupiter = q('D13', { rule: 'gravity', value: 1.4 });
    expect(questEligible(jupiter, inMode('2p', { on: true, points: 15, gravity: 1.4 }))).toBe(true);
    expect(questEligible(jupiter, inMode('2p', { on: true, points: 15 }))).toBe(false);
    expect(questEligible(jupiter, inMode('tournament', { on: true, points: 15, gravity: 1.4 }))).toBe(true);   // #1667: as in 2 Players
  });

  it('a Moon quest counts at 0.55 and at 0.7 alike, in both directions, and never at another gravity (#2492)', () => {
    for (const named of [0.55, 0.7]) {
      const moon = q('D14', { rule: 'gravity', value: named });
      for (const played of [0.55, 0.7]) expect(questEligible(moon, inMode('2p', { on: true, points: 15, gravity: played })), `${named} named, ${played} played`).toBe(true);
      expect(questEligible(moon, inMode('2p', { on: true, points: 15, gravity: 1.4 }))).toBe(false);
      expect(questEligible(moon, inMode('2p', { on: true, points: 15 }))).toBe(false);
      expect(questEligible(moon, inMode('2p', { points: 15, gravity: 0.7 }))).toBe(false);
    }
    // A gravity quest of Jupiter never takes the Moon value.
    expect(questEligible(q('D13', { rule: 'gravity', value: 1.4 }), inMode('2p', { on: true, points: 15, gravity: 0.55 }))).toBe(false);
  });

  it('the visit quest counts in no game, and an unknown type never counts', () => {
    expect(questEligible(q('W01'), inMode('bot'))).toBe(false);
    expect(questEligible(q('X99' as QuestInstance['typeId']), inMode('bot'))).toBe(false);
  });

  it('ignores how the match ended: a replay or an abnormal end is eligible but increments nothing', () => {
    const quest = q('D01');
    expect(questEligible(quest, capture)).toBe(true);
    expect(questIncrement(quest, capture, result)).toBe(1);
    expect(questIncrement(quest, capture, { ...result, replay: true })).toBe(0);
    for (const endKind of ['afk', 'forfeit', 'abandoned'] as const) expect(questIncrement(quest, capture, { ...result, endKind })).toBe(0);
  });
});

describe('a Custom tournament match counts as a Custom local match (#1667)', () => {
  it.each([10, 21])('every quest row gives the tournament the answer of 2 Players at %i points', points => {
    const params = { color: 'Blau', item: 'bumps', ball: 'ball:logo', botLevel: 1, rule: 'gravity' as const, value: 0.7 };
    const at = (mode: '2p' | 'tournament'): QuestMatchCapture => ({ ...capture, rules: { ...capture.rules, mode, custom: { ...CUSTOM_DEFAULT, on: true, points, gravity: 0.7 } } });
    for (const def of QUEST_CATALOGUE) {
      const q: QuestInstance = { id: 'q', typeId: def.id, slot: def.slot, target: 99, gold: def.gold, progress: 0, distinct: [], params };
      expect(questEligible(q, at('tournament')), def.id).toBe(questEligible(q, at('2p')));
    }
  });
});

describe('mild Custom rules count for standard quests (#1946)', () => {
  const q = (typeId: QuestInstance['typeId']): QuestInstance => ({ id: 'q', typeId, slot: 'A', target: 5, gold: 5, progress: 0, distinct: [], params: {} });
  const custom = (rules: Partial<typeof CUSTOM_DEFAULT>, mode: QuestMatchCapture['rules']['mode'] = '2p'): QuestMatchCapture =>
    ({ ...capture, rules: { mode, turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, ...rules } } });
  /** The list the maintainer approved on #1946: every other value of every other rule blocks. */
  const ALLOWED: Partial<Record<keyof typeof CUSTOM_DEFAULT, readonly unknown[]>> = {
    sets: [1, 3, 5], points: [15, 21, 25], speed: [1.25], net: [1.3], catchup: [true], speedup: [true], jump: [1.25],
  };

  it('every Custom choice counts exactly when it is on the approved list, in every mode where D01 counts', () => {
    for (const [rule, values] of Object.entries(CUSTOM_CHOICES) as [keyof typeof CUSTOM_DEFAULT, readonly unknown[]][]) {
      for (const value of values) {
        const allowed = value === CUSTOM_DEFAULT[rule] || (ALLOWED[rule] ?? []).includes(value);
        for (const mode of ['bot', '2p', 'tournament', 'online'] as const)
          expect(questEligible(q('D01'), custom({ [rule]: value }, mode)), `${rule}=${String(value)} in ${mode}`).toBe(allowed);
      }
    }
  });

  it('D12 counts best of 3 through the Custom sets rule, and reads the sets the match plays', () => {
    expect(questEligible(q('D12'), custom({ sets: 3 }))).toBe(true);
    expect(questEligible(q('D12'), custom({ sets: 3, catchup: true }))).toBe(true);
    expect(questEligible(q('D12'), custom({ sets: 3, gravity: 1.4 }))).toBe(false);
    expect(questEligible(q('D12'), custom({ sets: 5 }))).toBe(false);
    expect(questEligible(q('D12'), { ...custom({ sets: 1 }), rules: { ...custom({ sets: 1 }).rules, setsMode: 3 } })).toBe(false);
    expect(questEligible(q('D12'), { ...capture, rules: { ...capture.rules, setsMode: 3 } })).toBe(true);
  });

  it('D08 counts the Turbo speed: the Turbo setting, or Custom speed 1.25 (the turbo flag alone does not count under Custom rules)', () => {
    expect(questEligible(q('D08'), custom({ speed: 1.25 }))).toBe(true);
    expect(questEligible(q('D08'), custom({ speed: 1 }))).toBe(false);
    expect(questEligible(q('D08'), { ...custom({ speed: 1 }), rules: { ...custom({ speed: 1 }).rules, turbo: true } })).toBe(false);
    expect(questEligible(q('D08'), custom({ speed: 1.25, gravity: 1.4 }))).toBe(false);
    expect(questEligible(q('D08'), { ...capture, rules: { ...capture.rules, turbo: true } })).toBe(true);
    expect(questEligible(q('D08'), { ...capture, rules: { ...capture.rules, turbo: false } })).toBe(false);
  });

  it('Goldie (Custom speed 1.25) counts for the Turbo quest; the other bosses play at normal speed and do not', () => {
    for (const o of CAREER_OPPONENTS.filter(o => o.boss))
      expect(questEligible(q('D08'), { ...capture, rules: careerRuleInputs(o) }), o.id).toBe(o.id === 'goldie');
  });

  it.each(CAREER_OPPONENTS.filter(o => o.boss))('career boss $id counts for the standard quests and the best-of-3 quest', o => {
    const match: QuestMatchCapture = { ...capture, rules: careerRuleInputs(o) };
    for (const id of ['D01', 'D02', 'D09', 'D10', 'D12', 'W05'] as const) expect(questEligible(q(id), match), id).toBe(true);
  });
});

describe('the points quests count each Custom match (#2587)', () => {
  const POINTS = ['D02', 'W07'] as const;
  const q = (typeId: QuestInstance['typeId']): QuestInstance => ({ id: 'q', typeId, slot: 'A', target: 5, gold: 5, progress: 0, distinct: [], params: {} });
  const played = (mode: QuestMatchCapture['rules']['mode'], rules: Partial<typeof CUSTOM_DEFAULT>): QuestMatchCapture =>
    ({ ...capture, rules: { mode, turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, ...rules } } });

  it.each(POINTS)('%s counts every Custom choice of every rule, in every mode but Bot vs Bot', id => {
    for (const [rule, values] of Object.entries(CUSTOM_CHOICES) as [keyof typeof CUSTOM_DEFAULT, readonly unknown[]][])
      for (const value of values)
        for (const mode of ['bot', '2p', 'tournament', 'online'] as const)
          expect(questEligible(q(id), played(mode, { on: true, [rule]: value })), `${rule}=${String(value)} in ${mode}`).toBe(true);
  });

  it.each(POINTS)('%s counts sets to fewer than 15 points, gravity (also the retired 0.55) and several rules at once', id => {
    for (const rules of [{ points: 5 }, { points: 10, sets: 3 }, { gravity: 1.4 }, { gravity: 0.55 }, { gravity: 0.7, points: 7, speed: 1.5, net: 0.7, jump: 1.6, catchup: true }])
      expect(questEligible(q(id), played('2p', { on: true, ...rules })), JSON.stringify(rules)).toBe(true);
  });

  it.each(POINTS)('%s counts with Custom off as before and never in Bot vs Bot', id => {
    for (const mode of ['bot', '2p', 'tournament', 'online'] as const) expect(questEligible(q(id), played(mode, {})), mode).toBe(true);
    expect(questEligible(q(id), played('bots', { on: true, gravity: 1.4 }))).toBe(false);
    expect(questEligible(q(id), played('bots', {}))).toBe(false);
  });

  it.each(POINTS)('%s counts the points of a Custom match, and only of one that ends normally', id => {
    const m = played('bot', { on: true, gravity: 1.4, points: 10 });
    expect(questIncrement(q(id), m, result)).toBe(42);
    for (const endKind of ['afk', 'forfeit', 'abandoned'] as const) expect(questIncrement(q(id), m, { ...result, endKind })).toBe(0);
    expect(questIncrement(q(id), m, { ...result, replay: true })).toBe(0);
  });

  it('every other quest keeps its Custom rule (AC-5)', () => {
    const gravity = played('2p', { on: true, gravity: 1.4 });
    for (const id of ['D01', 'D03', 'D09', 'D10', 'D11', 'W05', 'W06', 'W08'] as const) expect(questEligible(q(id), gravity), id).toBe(false);
    const low = played('bot', { on: true, points: 10 });
    for (const id of ['W04', 'W03'] as const) expect(questEligible(q(id), low), id).toBe(false);
  });
});
