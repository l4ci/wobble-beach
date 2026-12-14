import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { UiContext } from '../../../src/ui/context';
import { ACH, ownedCounts } from '../../../src/data/achievements';
import { achievementRow } from '../../../src/ui/components/achievement-row';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import { newProfileStats } from '../../../src/profile/model';
import { createAchievementRewards, type AchievementRewardSource } from '../../../src/app/achievement-rewards';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  const observers: (() => void)[] = [];
  let html = '';
  function node() {
    const classes = new Set<string>(), attrs = new Map<string, string>();
    return { appendChild() {}, remove() {}, hidden: true, textContent: '', innerHTML: '', style: { display: '' }, title: '', dataset: {} as Record<string, string>,
      classes, attrs, classList: { toggle: (c: string, on?: boolean) => { if (on) classes.add(c); else classes.delete(c); }, contains: (c: string) => classes.has(c) },
      setAttribute: (k: string, v: string) => { attrs.set(k, v); }, getAttribute: (k: string) => attrs.get(k) ?? null, removeAttribute: (k: string) => { attrs.delete(k); },
      addEventListener() {}, focus() {}, contains: () => false, closest: () => null,
      querySelectorAll: () => [], querySelector: () => node(), insertAdjacentHTML: (_p: string, h: string) => { html += h; for (const m of h.matchAll(/id="([^"]+)"/g)) get(m[1]); } };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  vi.stubGlobal('document', { createElement: node, getElementById: get, querySelector: () => null, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('MutationObserver', class { constructor(cb: () => void) { observers.push(cb); } observe() {} });
  return { get, html: () => html, root: node() as unknown as HTMLElement, mutated: () => { for (const cb of observers) cb(); } };
}

// #1346 T4: the home gold chip shows the server's gold while its economy is live, and a note for results not booked yet.
function mount(economy?: { shown(id: string): { gold: number; xp: number; pending: number } | null }, extra: Partial<UiContext> = {}) {
  const d = dom();
  const ctx = {
    router: { show: vi.fn() }, session: { profile: { id: 'p', inventory: [] }, newsRead: [], stats: { p: { ...newProfileStats(), gold: 42 } }, purist: false },
    query: { phase: 'menu', menuMode: 'start', features: { inventory: true, replays: true, achievements: true, progression: true, accountNudges: true } },
    actions: { showSettings: vi.fn() }, deviceEnv: () => ({ coarseOnly: false, shortSide: 1200, gamepads: 0 }),
    ...(economy ? { economy } : {}), ...extra,
  } as unknown as UiContext;
  const handle = mountMainMenu(d.root, ctx);
  handle.render();
  return { d, handle, ctx };
}

describe('1346 gold chip with the server economy', () => {
  it('without the port or while the economy is not live: the profile gold, no note', () => {
    for (const m of [mount(), mount({ shown: () => null })]) {
      expect(m.d.get('m-gold-n').textContent).toBe('42');
      expect(m.d.get('m-gold-pending').hidden).toBe(true);
      expect(m.d.get('m-gold').attrs.get('aria-label')).toBe(`${t('screens.common.gold', { n: 42 })}, ${t('menu.main.wardrobe')}`);
    }
  });
  it('live: the server balance and no note while nothing waits', () => {
    const m = mount({ shown: () => ({ gold: 300, xp: 5, pending: 0 }) });
    expect(m.d.get('m-gold-n').textContent).toBe('300');
    expect(m.d.get('m-gold-pending').hidden).toBe(true);
  });
  it('live with waiting results: the note names the gold estimate and the chip name carries it', () => {
    let pending = 12;
    const m = mount({ shown: () => ({ gold: 300, xp: 5, pending }) });
    expect(m.d.get('m-gold-pending').hidden).toBe(false);
    expect(m.d.get('m-gold-pending').textContent).toBe(t('screens.menu.goldPending', { n: 12 }));
    expect(m.d.get('m-gold').attrs.get('aria-label')).toContain(t('screens.menu.goldPending', { n: 12 }));
    pending = 0; m.handle.render();
    expect(m.d.get('m-gold-pending').hidden).toBe(true);
    expect(m.d.get('m-gold-pending').textContent).toBe('');
  });
});


const paidWins: AchievementRewardTiers = { tiers: { wins: 1 }, payableTiers: { wins: 4 } };
/** The menu over the production tier owner (#1950); its scope and staleness rules are tested in tests/unit/app/achievement-rewards.test.ts. */
function rewardMenu(read: AchievementRewardSource['read'], mode: () => 'local' | 'live' | 'offline' = () => 'live') {
  const st = { ...newProfileStats(), games: 10, wins: 20 };
  const m = mount(undefined, {
    session: { profile: { id: 'p', inventory: [] }, newsRead: [], stats: { p: st } } as unknown as UiContext['session'],
    economy: { shown: () => null, mode }, achievementRewards: createAchievementRewards({ scope: () => 'a', mode, read }),
  });
  return { ...m, st };
}
function pendingRewards() {
  let resolve!: (tiers: AchievementRewardTiers | null) => void;
  const promise = new Promise<AchievementRewardTiers | null>(done => { resolve = done; });
  return { promise, resolve };
}
async function settleRewards() { await Promise.resolve(); await Promise.resolve(); }
function expectNoClaims(m: ReturnType<typeof rewardMenu>) {
  expect(m.d.get('m-ach1-badge').hidden).toBe(true);
  expect(m.d.get('m-ach1').attrs.has('aria-label')).toBe(false);
}

describe('1871 achievement badge with server rewards', () => {
  it('2440 ignores visibility mutations that leave the menu hidden, as synchronous layout probes do', () => {
    const shown = vi.fn(() => null);
    const m = mount({ shown }, { accountNudge: { due: false, shown() {} } });
    shown.mockClear();
    // The layout probe restores hidden before MutationObserver delivery; class writes can also preserve visibility.
    m.d.mutated(); m.d.mutated();
    expect(shown).not.toHaveBeenCalled();
    m.d.get('m-step1').hidden = false;
    m.d.root.hidden = false;
    m.d.mutated();
    expect(shown).toHaveBeenCalledOnce();
  });
  it('2440 reads once across five idle minutes of background menu renders, even while hidden', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => paidWins), m = rewardMenu(read);
    await settleRewards();
    // Account/economy notifications and visibility observers can render the home while any other screen is open.
    for (let second = 1; second <= 300; second++) {
      await vi.advanceTimersByTimeAsync(1000);
      m.handle.render();
      await settleRewards();
    }
    console.info(`2440 idle achievements reads over 300s: ${read.mock.calls.length}`);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('2440 caps failed reads at six over the inclusive five-minute idle window', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => null), m = rewardMenu(read, () => 'offline');
    await settleRewards();
    for (let second = 1; second <= 300; second++) {
      await vi.advanceTimersByTimeAsync(1000);
      m.handle.render(); await settleRewards();
    }
    console.info(`2440 failed idle achievements reads over 300s: ${read.mock.calls.length}`);
    expect(read).toHaveBeenCalledTimes(6);
  });
  it('counts only rows with a server-backed claim and uses that count in the accessible name', async () => {
    const m = rewardMenu(async () => paidWins);
    await settleRewards();
    const buttons = ACH.map(a => achievementRow(a, m.st, ownedCounts([]), { gold: true, claim: true, rewardTier: paidWins.tiers[a.id] ?? 0 })).join('').match(/data-claim=/g) ?? [];
    expect(buttons).toHaveLength(1);
    expect(m.d.get('m-ach1-badge').textContent).toBe('1');
    expect(m.d.get('m-ach1-badge').hidden).toBe(false);
    expect(m.d.get('m-ach1').attrs.get('aria-label')).toBe(`${t('menu.main.achievements')} · ${t('screens.ach.openClaims', { n: 1 })}`);
  });

  it('shows no count while tiers are pending or the read fails', async () => {
    const pending = pendingRewards(), m = rewardMenu(() => pending.promise);
    expectNoClaims(m);
    pending.resolve(null); await settleRewards();
    expectNoClaims(m);
  });

  it('keeps the home claim mark current when an economy change invalidates cached tiers', async () => {
    const pending = pendingRewards();
    const read = vi.fn<AchievementRewardSource['read']>().mockResolvedValueOnce(paidWins).mockImplementation(() => pending.promise);
    const m = rewardMenu(read);
    await settleRewards();
    expect(m.d.get('m-ach1-badge').textContent).toBe('1');
    expect(m.d.get('m-ach1-badge').hidden).toBe(false);
    // The production economy changed callback invalidates the owner, then renders Home.
    m.ctx.achievementRewards!.load('p', 'reset');
    m.handle.render();
    expectNoClaims(m);
    m.handle.render(); m.handle.render();
    expect(read).toHaveBeenCalledTimes(2);
    pending.resolve({ tiers: { games: 1, wins: 1 }, payableTiers: { games: 4, wins: 4 } });
    await settleRewards();
    expect(m.d.get('m-ach1-badge').hidden).toBe(false);
    expect(m.d.get('m-ach1-badge').textContent).toBe('2');
    expect(m.d.get('m-ach1').attrs.get('aria-label')).toContain(t('screens.ach.openClaims', { n: 2 }));
    m.handle.render(); await settleRewards();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('hides the badge for unpaid tiers and after all server-backed tiers are claimed', async () => {
    let rewards = paidWins;
    const m = rewardMenu(async () => rewards);
    await settleRewards();
    m.st.achClaims = { wins: 1 };
    m.handle.render(); await settleRewards();
    expectNoClaims(m); // games and wins tier 2 remain locally open
    rewards = { tiers: {}, payableTiers: {} };
    m.st.achClaims = {};
    m.ctx.achievementRewards!.load('p', 'reset');
    m.handle.render(); await settleRewards();
    expectNoClaims(m);
  });

  it('refreshes tiers on an economy change after an unknown read has backed off', async () => {
    vi.useFakeTimers();
    let rewards: AchievementRewardTiers | null = null;
    const m = rewardMenu(async () => rewards);
    await settleRewards(); expectNoClaims(m);
    rewards = paidWins; m.handle.render(); await settleRewards();
    expectNoClaims(m);
    await vi.advanceTimersByTimeAsync(60_000);
    m.ctx.achievementRewards!.load('p', 'reset'); await settleRewards();
    expect(m.d.get('m-ach1-badge').textContent).toBe('1');
    rewards = { tiers: { games: 1, wins: 2 }, payableTiers: { games: 4, wins: 4 } };
    m.ctx.achievementRewards!.load('p', 'reset');
    m.handle.render(); await settleRewards();
    expect(m.d.get('m-ach1-badge').textContent).toBe('2');
  });

  it('keeps the existing local count and hides it for a guest without reading the server', () => {
    const read = vi.fn(async () => paidWins), m = rewardMenu(read, () => 'local');
    expect(m.d.get('m-ach1-badge').textContent).toBe('2');
    expect(m.d.get('m-ach1').attrs.get('aria-label')).toContain(t('screens.ach.openClaims', { n: 2 }));
    m.ctx.session.profile = null; m.handle.render();
    expectNoClaims(m);
    expect(read).not.toHaveBeenCalled();
  });

  it('caps known server rewards offline too', async () => {
    const m = rewardMenu(async () => paidWins, () => 'offline');
    await settleRewards();
    expect(m.d.get('m-ach1-badge').textContent).toBe('1');
  });
});
