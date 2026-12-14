import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountStats } from '../../../src/ui/screens/stats';
import type { StatsPorts } from '../../../src/ui/screens/stats';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import { claimAchievement } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';
import { createAchievementRewards } from '../../../src/app/achievement-rewards';
import { stubDocument } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); });

function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  function node() {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, ((event: unknown) => void)[]>();
    return { appendChild() {}, append() {}, remove() {}, add() {}, hidden: true, textContent: '', innerHTML: '', className: '', value: '', style: {}, dataset: {} as Record<string, string>,
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
      setAttribute: (k: string, v: string) => { attrs.set(k, v); }, getAttribute: (k: string) => attrs.get(k) ?? null, removeAttribute: (k: string) => { attrs.delete(k); },
      addEventListener: (type: string, fn: (event: unknown) => void) => { listeners.set(type, [...listeners.get(type) ?? [], fn]); },
      fire: (type: string, event: unknown) => { for (const fn of listeners.get(type) ?? []) fn(event); }, focus() {}, contains: () => false, closest: () => null, matches: () => false,
      querySelectorAll: () => [], querySelector: () => null, insertAdjacentHTML: (_p: string, h: string) => { for (const m of h.matchAll(/id="([^"]+)"/g)) get(m[1]); } };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  stubDocument({ createElement: node, getElementById: get, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, activeElement: null });
  vi.stubGlobal('Option', class {});
  return { get, root: node() as unknown as HTMLElement };
}

const paidWins: AchievementRewardTiers = { tiers: { wins: 1 }, payableTiers: { wins: 4 } };
const settle = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

describe('1950 achievements screen reads the shared reward tiers', () => {
  it('loads the server tiers after the economy turns live while the screen is open', async () => {
    const d = dom();
    let mode: 'local' | 'live' = 'local';
    const read = vi.fn(async () => paidWins);
    const ctx = {
      economy: { shown: () => null, mode: () => mode },
      achievementRewards: createAchievementRewards({ scope: () => 'a', mode: () => mode, read }),
      router: { show: (id: string) => { d.get(id).hidden = false; } },
      home: { title() {} },
      query: { features: { achievements: true, progression: true } },
      session: { profile: { id: 'p', inventory: [] }, stats: { p: { ...newProfileStats(), games: 10, wins: 20 } } },
      profileActions: { claimAchievement: () => 0 },
    } as unknown as StatsPorts;
    const stats = mountStats(d.root, ctx, () => {});
    stats.show('menu', 'ach');
    await settle();
    expect(read).not.toHaveBeenCalled();
    // The economy's first read finishes: wiring repaints the open screen (app/wire/account.ts `changed`).
    mode = 'live'; stats.render();
    await settle();
    expect(read).toHaveBeenCalledWith('p');
    expect(d.get('pf-ach').innerHTML).toContain('data-claim="wins"');
  });
});

describe('1983 the Gold tile reads the gold the profile shows', () => {
  const goldTile = (economy?: { shown: () => { gold: number; xp: number; pending: number } | null }): string => {
    const d = dom();
    const ctx = {
      ...economy ? { economy: { ...economy, mode: () => 'live' } } : {},
      router: { show: (id: string) => { d.get(id).hidden = false; } },
      home: { title() {} },
      query: { features: { achievements: true, progression: true } },
      session: { profile: { id: 'p', inventory: [] }, stats: { p: { ...newProfileStats(), gold: 120 } } },
    } as unknown as StatsPorts;
    mountStats(d.root, ctx, () => {}).show('menu', 'stats');
    return /data-stat="gold"[^]*?<b[^>]*>([^<]*)</.exec(d.get('pf-stats').innerHTML)?.[1] ?? 'no tile';
  };
  it('shows the server balance while the economy is live, not the frozen local gold', () => {
    expect(goldTile({ shown: () => ({ gold: 4321, xp: 0, pending: 0 }) })).toBe('4321');
  });
  it('shows the local gold for a guest or with the switch off', () => {
    expect(goldTile()).toBe('120');
    expect(goldTile({ shown: () => null })).toBe('120');
  });
});


describe('2319 achievement order snapshots', () => {
  const rowIds = (html: string): string[] => [...html.matchAll(/data-ach="([^"]+)"/g)].map(m => m[1]);
  it('keeps the opening order through claims and rerenders, then sorts on reopening', () => {
    const d = dom(), st = { ...newProfileStats(), games: 5, wins: 1 };
    const ctx = {
      router: { show: (id: string) => { d.get(id).hidden = false; } }, home: { title() {} },
      query: { features: { achievements: true, progression: true } },
      session: { profile: { id: 'p', inventory: [] }, stats: { p: st } },
      profileActions: { claimAchievement: (id: string) => claimAchievement(st, id) },
    } as unknown as StatsPorts;
    const screen = mountStats(d.root, ctx, () => {});
    screen.show('menu', 'ach');
    const opened = rowIds(d.get('pf-ach').innerHTML);
    expect(opened[0]).toBe('wins');
    d.get('pf-ach').fire('click', { target: { closest: () => ({ dataset: { claim: 'wins' } }) } });
    expect(st.achClaims).toEqual({ wins: 1 });
    screen.render(); screen.setTab('stats'); screen.setTab('ach');
    expect(rowIds(d.get('pf-ach').innerHTML)).toEqual(opened);
    screen.show('menu', 'ach');
    expect(rowIds(d.get('pf-ach').innerHTML).slice(0, 3)).toEqual(['games', 'goldearned', 'wins']);
    screen.show('pause', 'ach');
    expect(rowIds(d.get('pf-ach').innerHTML).slice(0, 3)).toEqual(['games', 'goldearned', 'wins']);
  });
  it('finalizes the opening snapshot with fresh server tiers, then holds it stable', async () => {
    const d = dom(), st = { ...newProfileStats(), games: 40, wins: 1 };
    let reply: AchievementRewardTiers = { tiers: { wins: 1 }, payableTiers: { wins: 4 } };
    const rewards = createAchievementRewards({ scope: () => 'a', mode: () => 'live', read: async () => reply });
    const ctx = {
      achievementRewards: rewards,
      router: { show: (id: string) => { d.get(id).hidden = false; } }, home: { title() {} },
      query: { features: { achievements: true, progression: true } },
      session: { profile: { id: 'p', inventory: [] }, stats: { p: st } },
      profileActions: { claimAchievement: () => 0 },
    } as unknown as StatsPorts;
    const screen = mountStats(d.root, ctx, () => {});
    screen.show('menu', 'ach'); await settle();
    expect(rowIds(d.get('pf-ach').innerHTML)[0]).toBe('wins');
    st.achClaims = { wins: 1 };
    reply = { tiers: {}, payableTiers: { wins: 4 } };
    rewards.load('p', 'reset'); await settle();
    expect(rowIds(d.get('pf-ach').innerHTML)[0]).toBe('wins');
    screen.show('menu', 'ach'); await settle();
    expect(rowIds(d.get('pf-ach').innerHTML)[0]).toBe('games');
  });
});
