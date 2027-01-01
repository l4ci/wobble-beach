import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountAchievementList, type AchievementListPorts } from '../../../src/ui/components/achievement-list';
import type { Profile } from '../../../src/config/types';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import { claimAchievement } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';
import { createAchievementRewards } from '../../../src/app/achievement-rewards';
import { fakeDom } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); });

type StatsPorts = AchievementListPorts & { session: { profile: Profile | null } };
/** The list as Goals drives it: a reset per opening, and a repaint when a reply lands. */
function mountStats(ctx: StatsPorts) {
  let pause = false;
  const list = mountAchievementList(ctx, { profile: () => ctx.session.profile, pause: () => pause, activeId: () => ctx.session.profile?.id ?? null, repaint: () => list.render() });
  ctx.achievementRewards?.subscribe(() => list.render());
  return { render: list.render, show(from: 'menu' | 'pause') { pause = from === 'pause'; list.reset(); list.render(); } };
}
function dom() {
  const d = fakeDom({ hidden: true, extend: () => ({ add() {} }) });
  vi.stubGlobal('Option', class {});
  return d;
}

const paidWins: AchievementRewardTiers = { tiers: { wins: 1 }, payableTiers: { wins: 4 } };
const settle = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

describe('1950 achievement list reads the shared reward tiers', () => {
  it('loads the server tiers after the economy turns live while the screen is open', async () => {
    const d = dom();
    let mode: 'local' | 'live' = 'local';
    const read = vi.fn(async () => paidWins);
    const ctx = {
      cloud: { economy: { shown: () => null, mode: () => mode } },
      achievementRewards: createAchievementRewards({ scope: () => 'a', mode: () => mode, read }),
      router: { show: (id: string) => { d.get(id).hidden = false; } },
      home: { title() {} },
      query: { features: { achievements: true, progression: true } },
      session: { profile: { id: 'p', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } }, stats: { p: { ...newProfileStats(), games: 10, wins: 20 } } },
      profileActions: { claimAchievement: () => 0 },
    } as unknown as StatsPorts;
    const stats = mountStats(ctx);
    stats.show('menu');
    await settle();
    expect(read).not.toHaveBeenCalled();
    // The economy's first read finishes: wiring repaints the open screen (app/wire/account.ts `changed`).
    mode = 'live'; stats.render();
    await settle();
    expect(read).toHaveBeenCalledWith('p');
    expect(d.get('pf-ach').innerHTML).toContain('data-claim="wins"');
  });
});

describe('2319 achievement order snapshots', () => {
  const rowIds = (html: string): string[] => [...html.matchAll(/data-ach="([^"]+)"/g)].map(m => m[1]);
  it('keeps the opening order through claims and rerenders, then sorts on reopening', () => {
    const d = dom(), st = { ...newProfileStats(), games: 5, wins: 1 };
    const ctx = {
      router: { show: (id: string) => { d.get(id).hidden = false; } }, home: { title() {} },
      query: { features: { achievements: true, progression: true } },
      session: { profile: { id: 'p', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } }, stats: { p: st } },
      profileActions: { claimAchievement: (id: string) => claimAchievement(st, id) },
    } as unknown as StatsPorts;
    const screen = mountStats(ctx);
    screen.show('menu');
    const opened = rowIds(d.get('pf-ach').innerHTML);
    expect(opened[0]).toBe('wins');
    d.get('pf-ach').fire('click', { target: { closest: () => ({ dataset: { claim: 'wins' } }) } });
    expect(st.achClaims).toEqual({ wins: 1 });
    screen.render(); screen.render();
    expect(rowIds(d.get('pf-ach').innerHTML)).toEqual(opened);
    screen.show('menu');
    expect(rowIds(d.get('pf-ach').innerHTML).slice(0, 3)).toEqual(['games', 'goldearned', 'wins']);
    screen.show('pause');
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
      session: { profile: { id: 'p', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } }, stats: { p: st } },
      profileActions: { claimAchievement: () => 0 },
    } as unknown as StatsPorts;
    const screen = mountStats(ctx);
    screen.show('menu'); await settle();
    expect(rowIds(d.get('pf-ach').innerHTML)[0]).toBe('wins');
    st.achClaims = { wins: 1 };
    reply = { tiers: {}, payableTiers: { wins: 4 } };
    rewards.load('p', 'reset'); await settle();
    expect(rowIds(d.get('pf-ach').innerHTML)[0]).toBe('wins');
    screen.show('menu'); await settle();
    expect(rowIds(d.get('pf-ach').innerHTML)[0]).toBe('games');
  });
});

describe('2785 a late claim answer and the focus', () => {
  function claiming() {
    const d = dom(), body = {}, button = { dataset: { claim: 'wins' }, isConnected: true };
    let answer!: (gold: number) => void;
    const ctx = {
      router: { show: (id: string) => { d.get(id).hidden = false; } }, home: { title() {} },
      query: { features: { achievements: true, progression: true } },
      session: { profile: { id: 'p', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } }, stats: { p: { ...newProfileStats(), wins: 1 } } },
      profileActions: { claimAchievement: () => new Promise<number>(resolve => { answer = resolve; }) },
    } as unknown as StatsPorts;
    mountStats(ctx).show('menu');
    const doc = d.document as unknown as { body: unknown; activeElement: unknown };
    doc.body = body; doc.activeElement = button;
    // No claim button is left, so the hand-over goes to the filter.
    const filter = vi.spyOn(d.get('pf-achfilter'), 'focus');
    d.get('pf-ach').fire('click', { target: { closest: () => button } });
    return { doc, body, button, filter, reply: async () => { answer(10); await settle(); } };
  }
  it('hands the focus over while it is still on the pressed button', async () => {
    const c = claiming();
    await c.reply();
    expect(c.filter).toHaveBeenCalledOnce();
  });
  it('hands the focus over when a repaint took the pressed button and left the focus on nothing', async () => {
    const c = claiming();
    c.button.isConnected = false; c.doc.activeElement = c.body;
    await c.reply();
    expect(c.filter).toHaveBeenCalledOnce();
  });
  it('leaves the focus alone after the player moved on', async () => {
    const c = claiming();
    c.doc.activeElement = { id: 'quest-close' };
    await c.reply();
    expect(c.filter).not.toHaveBeenCalled();
  });

  /** `pf-ach` with real claim buttons: writing the markup replaces them all, and a focused one leaves the focus on the body, as in a browser. */
  function claimingLive() {
    const d = dom(), st = { ...newProfileStats(), wins: 20, games: 40, points: 100 };
    type Button = { dataset: { claim: string }; isConnected: boolean; focus(): void };
    const body = {}, doc = d.document as unknown as { body: unknown; activeElement: unknown };
    doc.body = body; doc.activeElement = body;
    let buttons: Button[] = [], markup = '';
    Object.defineProperties(d.get('pf-ach'), {
      innerHTML: { get: () => markup, set(html: string) {
        for (const b of buttons) { b.isConnected = false; if (doc.activeElement === b) doc.activeElement = body; }
        markup = html;
        buttons = [...html.matchAll(/data-claim="([^"]+)"/g)].map(m => {
          const b: Button = { dataset: { claim: m[1] }, isConnected: true, focus() { doc.activeElement = b; } };
          return b;
        });
      } },
      querySelectorAll: { value: (selector: string) => selector.includes('data-claim') ? buttons : [] },
      contains: { value: (node: unknown) => buttons.includes(node as Button) },
    });
    let answer!: (gold: number) => void;
    const ctx = {
      router: { show: (id: string) => { d.get(id).hidden = false; } }, home: { title() {} },
      query: { features: { achievements: true, progression: true } },
      session: { profile: { id: 'p', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } }, stats: { p: st } },
      profileActions: { claimAchievement: (id: string) => new Promise<number>(resolve => { answer = gold => { claimAchievement(st, id); resolve(gold); }; }) },
    } as unknown as StatsPorts;
    const screen = mountStats(ctx);
    screen.show('menu');
    const button = (id: string): Button => buttons.find(b => b.dataset.claim === id)!;
    const ids = (): string[] => buttons.map(b => b.dataset.claim);
    const press = (id: string): void => { const b = button(id); b.focus(); d.get('pf-ach').fire('click', { target: { closest: () => b } }); };
    return { screen, ids, button, press, focused: () => (doc.activeElement as Partial<Button>).dataset?.claim, reply: async () => { answer(10); await settle(); } };
  }
  it.each([false, true])('keeps the focus on the claim button the player moved to (repaint before the answer: %s)', async repaint => {
    const c = claimingLive(), [first, ...rest] = c.ids(), moved = rest.at(-1)!;
    expect(rest.length).toBeGreaterThan(1);   // the last button is not the neighbour that a hand-over would pick
    c.press(first);
    c.button(moved).focus();
    if (repaint) c.screen.render();
    await c.reply();
    expect(c.ids()).toEqual([first, ...rest].filter(id => id !== first));
    expect(c.focused()).toBe(moved);
  });
  it('hands the focus to the next claim button when a repaint before the answer kept the pressed one', async () => {
    const c = claimingLive(), [first, second] = c.ids();
    expect(second).toBeDefined();
    c.press(first);
    c.screen.render();
    await c.reply();
    expect(c.focused()).toBe(second);
  });
});

it('moves recent unlocks first only over the pause list', () => {
  const d = dom(), ids = (): string[] => [...d.get('pf-ach').innerHTML.matchAll(/data-ach="(\w+)"/gu)].map(m => m[1]!);
  const list = mountStats({ recentUnlocks: { ids: () => ['wins'] }, query: { features: { progression: true } },
    session: { profile: { id: 'p', inventory: [] }, stats: { p: newProfileStats() } } } as unknown as StatsPorts);
  list.show('menu'); const fixed = ids();
  list.show('pause'); const moved = ids();
  expect(moved[0]).toBe('wins');
  expect([...moved].sort()).toEqual([...fixed].sort());
  list.show('menu'); expect(ids()).toEqual(fixed);
});

describe('3255 claim all', () => {
  const openStats = (): ReturnType<typeof newProfileStats> => ({ ...newProfileStats(), games: 100, wins: 20, points: 500 });
  /** A server that books a claim once; `answer` decides whether its reply reaches the device. */
  function setup(st = openStats()) {
    const d = dom(), booked: string[] = [], asked: string[] = [], waiting: (() => void)[] = [];
    const net = { drop: false, offline: false, refuse: 0 };
    const ctx = {
      query: { features: { achievements: true, progression: true } },
      cloud: { economy: { shown: () => null, mode: () => net.offline ? 'offline' : 'local' } },
      session: { profile: { id: 'p', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } }, stats: { p: st } },
      profileActions: {
        claimAchievement: (id: string) => {
          asked.push(id);
          return new Promise<number>(resolve => waiting.push(() => {
            // Refused, busy, 429 or 5xx: nothing is booked and nothing recorded.
            if (asked.length === net.refuse) { resolve(0); return; }
            // Booked already: the device records it, as the economy port does on the server's `claimed`.
            if (!booked.includes(id)) booked.push(id);
            if (net.drop) { net.drop = false; net.offline = true; resolve(0); return; }
            claimAchievement(st, id); resolve(1);
          }));
        },
      },
    } as unknown as StatsPorts;
    const screen = mountStats(ctx);
    screen.show('menu');
    const button = d.get('pf-claimall');
    const press = (): void => { button.fire('click'); };
    /** Answers every command, the ones the answers cause included. */
    const answerAll = async (): Promise<void> => { while (waiting.length) { waiting.shift()!(); await settle(); } };
    return { d, screen, button, press, answerAll, asked, booked, net, st };
  }

  it('is hidden without an open reward and over the pause list', () => {
    expect(setup(newProfileStats()).button.hidden).toBe(true);
    const f = setup();
    expect(f.button.hidden).toBe(false);
    f.screen.show('pause');
    expect(f.button.hidden).toBe(true);
  });

  it('claims every open reward once, one command at a time, also when tapped twice', async () => {
    const f = setup();
    f.press(); f.press();
    expect(f.asked).toHaveLength(1);
    await f.answerAll();
    expect(f.asked.length).toBeGreaterThan(2);
    expect(new Set(f.asked).size).toBe(f.asked.length);
    expect(f.button.hidden).toBe(true);
    f.press();
    expect(new Set(f.asked).size).toBe(f.asked.length);
  });

  it('stops when the connection drops and books each reward once on the next press', async () => {
    const f = setup();
    f.net.drop = true;
    f.press();
    await f.answerAll();
    expect(f.asked).toHaveLength(1);
    expect(f.button.hidden).toBe(false);
    f.net.offline = false;
    f.screen.render();
    f.press();
    await f.answerAll();
    expect(f.booked.length).toBeGreaterThan(2);
    expect(new Set(f.booked).size).toBe(f.booked.length);
    expect(f.button.hidden).toBe(true);
  });

  it('ends at the first claim the server does not book and keeps the rest for the next press', async () => {
    const f = setup();
    f.net.refuse = 2;
    f.press();
    expect(f.button.getAttribute('aria-disabled')).toBe('true');
    await f.answerAll();
    expect(f.asked).toHaveLength(2);
    expect(f.booked).toHaveLength(1);
    expect(f.button.hidden).toBe(false);
    expect(f.button.getAttribute('aria-disabled')).toBe('false');
    f.press();
    await f.answerAll();
    expect(f.button.hidden).toBe(true);
    expect(new Set(f.booked).size).toBe(f.booked.length);
  });

  it('moves the focus to the filter only from the pressed button or from nothing', async () => {
    for (const moved of [false, true]) {
      const f = setup(), doc = f.d.document as unknown as { activeElement: unknown };
      const filter = f.d.get('pf-achfilter'), focus = vi.fn();
      filter.focus = focus;
      doc.activeElement = f.button;
      f.press();
      if (moved) doc.activeElement = {};
      await f.answerAll();
      expect(focus).toHaveBeenCalledTimes(moved ? 0 : 1);
    }
  });

  it('paints a local run once, at its end', () => {
    const d = dom(), st = openStats(), repaint = vi.fn();
    const profile = { id: 'p', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } } as unknown as Profile;
    const asked: string[] = [];
    const list = mountAchievementList({ query: { features: { progression: true } }, session: { stats: { p: st } },
      profileActions: { claimAchievement: (id: string) => { asked.push(id); return claimAchievement(st, id); } },
    } as unknown as AchievementListPorts, { profile: () => profile, pause: () => false, activeId: () => 'p', repaint });
    list.render();
    d.get('pf-claimall').fire('click');
    expect(asked.length).toBeGreaterThan(2);
    expect(repaint).toHaveBeenCalledOnce();
  });
});
