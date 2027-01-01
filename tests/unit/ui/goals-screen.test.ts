import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import { mountQuests, type QuestsPorts } from '../../../src/ui/screens/quests';
import { goalClaims, goalClaimSum, type GoalClaimPorts } from '../../../src/ui/components/goal-claims';
import type { Profile } from '../../../src/config/types';
import { newProfileStats } from '../../../src/profile/model';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import { fakeDom } from './fake-dom';

afterEach(() => vi.unstubAllGlobals());

/** A quest of the catalogue; `done` leaves its gold to collect. */
function quest(typeId: QuestInstance['typeId'], slot: QuestInstance['slot'], done: boolean): QuestInstance {
  const def = questDefinition(typeId)!, target = def.targets[0]!;
  return { id: `p1:${typeId}:${slot}`, typeId, slot, target, gold: def.gold, progress: done ? target : 0, distinct: [], params: {} };
}
const board = (daily: boolean, weekly: boolean): QuestState => ({
  schemaVersion: 1, settlementSequence: 0, zone: 'UTC', archived: [],
  daily: { key: '2026-11-14', kind: 'daily', catalogueVersion: 1, quests: [quest('D02', 'A', daily), quest('D09', 'C', false)] },
  weekly: { key: '2026-11-09', kind: 'weekly', catalogueVersion: 1, quests: [quest('W04', 'T', weekly)] },
});

function goals(gold: { daily?: boolean; weekly?: boolean; ach?: boolean }) {
  vi.stubGlobal('Option', class {});
  const dom = fakeDom(), el = dom.get('m-quests-screen');
  el.hidden = true;
  el.querySelector = () => null;
  Object.assign(dom.get('quest-content'), { id: 'quest-content' });
  const profile = { id: 'p1', name: 'Ada', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } };
  const ctx = {
    session: { profile, profiles: [profile], stats: { p1: { ...newProfileStats(), wins: gold.ach ? 1 : 0 } } },
    query: { features: { quests: true, achievements: true, progression: true }, profileAt: () => profile },
    router: { show: () => { el.hidden = false; } }, home: { title() {} },
    quests: { view: () => ({ state: board(!!gold.daily, !!gold.weekly), status: 'saved', pendingReceiptIds: [] }), subscribe: () => () => {}, claim: async () => 0 },
    profileActions: { claimAchievement: () => 0 },
  } as unknown as QuestsPorts;
  const handle = mountQuests(dom.root, ctx, () => {});
  const opener = { isConnected: true, focus() {} } as unknown as HTMLElement;
  const shown = (): string => !dom.get('goals-ach').hidden ? 'ach' : /data-quest-period="(\w+)"/.exec(dom.get('quest-content').innerHTML)?.[1] ?? 'none';
  return { handle, opener, shown, dom };
}

describe('3085 the tab on which Goals opens', () => {
  it.each([
    ['nothing to collect: Today', {}, 'daily'],
    ['only this week', { weekly: true }, 'weekly'],
    ['only an achievement', { ach: true }, 'ach'],
    ['this week and an achievement: the first of them', { weekly: true, ach: true }, 'weekly'],
    ['all three: Today', { daily: true, weekly: true, ach: true }, 'daily'],
  ] as const)('%s', (_name, gold, tab) => {
    const f = goals(gold);
    f.handle.open('menu', f.opener);
    expect(f.shown()).toBe(tab);
  });
  it('an address can name the tab', () => {
    const f = goals({ daily: true });
    f.handle.open('menu', f.opener, 'ach');
    expect(f.shown()).toBe('ach');
    expect(f.dom.get('pf-ach').innerHTML).toContain('data-ach="wins"');
  });
  it('over the pause list an achievement has nothing to collect, so Goals opens on Today', () => {
    const f = goals({ ach: true });
    f.handle.open('pause', f.opener);
    expect(f.shown()).toBe('daily');
    f.handle.open('pause', f.opener, 'ach');
    expect(f.dom.get('pf-ach').innerHTML).not.toContain('data-claim');
  });
});

describe('3085 how many entries have gold to collect', () => {
  const ctx = (gold: { reply?: null; pause?: boolean }) => {
    const profile = { id: 'p1', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } } as unknown as Profile;
    const ports = {
      session: { stats: { p1: { ...newProfileStats(), wins: 1, games: 10 } } }, query: { features: { progression: true } },
      quests: { view: () => ({ state: board(true, true), status: 'saved', pendingReceiptIds: [] }) },
      achievementRewards: { tiers: () => gold.reply },
    } as unknown as GoalClaimPorts;
    return goalClaims(ports, profile, gold.pause);
  };
  it('counts each tab, and the sum of them for the bottom bar', () => {
    expect(ctx({})).toEqual({ daily: 1, weekly: 1, ach: 2 });
    expect(goalClaimSum(ctx({}))).toBe(4);
  });
  it('counts the quests only while the achievement rewards load', () => expect(goalClaimSum(ctx({ reply: null }))).toBe(2));
  it('counts no achievements over the pause list, where none can be claimed', () => expect(ctx({ pause: true })).toEqual({ daily: 1, weekly: 1, ach: 0 }));
  it('counts nothing without a player', () => expect(goalClaimSum(goalClaims({} as GoalClaimPorts, null))).toBe(0));
});
