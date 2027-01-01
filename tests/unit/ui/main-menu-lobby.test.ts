import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import { GOLD_COIN } from '../../../src/ui/components/gold-chip';
import { newProfileStats } from '../../../src/profile/model';
import { t } from '../../../src/i18n';
import { careerState } from '../../../src/profile/career';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { MainMenuPorts } from '../../../src/ui/screens/main-menu';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

/** Same fake DOM as the wardrobe tests: ids found in inserted HTML become nodes. */
function dom() {
  return fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div') }) });
}
function mount(profile: object | null = { id: 'p', inventory: [] }, quests?: MainMenuPorts['quests']) {
  const d = dom();
  const showQuests = vi.fn(), openWardrobe = vi.fn(), openReplays = vi.fn(), openNews = vi.fn();
  const modeSelect = { render: vi.fn() }, playAgain = vi.fn(() => true);
  const ctx = fakePorts<MainMenuPorts>({ router: { show: vi.fn(), onShown() {} }, screens: { modeSelect }, session: { profile, stats: { p: { ...newProfileStats(), gold: 245 } } },
    query: { itemSeasons: () => [], features: { inventory: true, replays: true, achievements: true, quests: true, progression: true } },
    quests, actions: { playAgain, showQuests, openWardrobe, openReplays, openNews }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) });
  const handle = mountMainMenu(d.root, ctx);
  return { d, ctx, handle, showQuests, openWardrobe, modeSelect, playAgain };
}
/** The markup of one container element: everything from its opening tag to the matching close. */
function section(html: string, open: string): string {
  const start = html.indexOf(open);
  expect(start, `${open} present`).toBeGreaterThanOrEqual(0);
  return html.slice(start, html.indexOf('</nav>', start));
}

describe('1126 Lobby home', () => {
  it('puts the five bottom-bar entries in order with Spielen in the centre', () => {
    const html = mount().d.html();
    const nav = section(html, '<nav class="home-nav');
    const order = ['m-inv1', 'm-friends1', 'm-playbig', 'm-quests', 'm-board1'].map(id => nav.indexOf(`id="${id}"`));
    expect(order.every(i => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it('has the event button and Again above the bar, and no mode buttons (#3080)', () => {
    const html = mount().d.html();
    expect(html).not.toContain('data-quick');
    expect(html.indexOf('id="m-event"')).toBeGreaterThan(0);
    expect(html.indexOf('id="m-again"')).toBeGreaterThan(html.indexOf('id="m-event"'));
  });
  it('has no icon on PLAY (#3080)', () => {
    const html = mount().d.html(), go = html.slice(html.indexOf('id="m-playbig"'));
    expect(go.slice(0, go.indexOf('</button>'))).not.toContain('<svg');
  });
  it('drops the old home furniture: admin dock, wardrobe link, desktop news panel and quest card', () => {
    const html = mount().d.html();
    for (const id of ['m-admin1', 'm-wardrobe', 'm-news-panel', 'm-quest-card']) expect(html).not.toContain(`id="${id}"`);
  });
  it('keeps news and replays as top icons and shows the gold balance', () => {
    const m = mount();
    const top = m.d.html().slice(m.d.html().indexOf('class="home-top"'), m.d.html().indexOf('<nav class="home-nav'));
    expect(top).toContain('id="m-news-icon"'); expect(top).toContain('id="m-replays1"'); expect(top).toContain('id="m-gold"');
    expect(m.d.get('m-gold-n').textContent).toBe('245');
  });
  it.each([
    ['accounts', true, true, '2', '2', ''],
    ['no accounts', true, false, '1', '1', ''],
    ['purist with accounts', false, true, '1', '1', ''],
    ['purist without accounts', false, false, '0', '0', 'bare'],
  ])('sizes the dock to its shown entries: %s (#2823)', (_name, on, accounts, left, right, dockless) => {
    const d = dom();
    const cloud = accounts ? { account: { view: { enabled: true, session: null } }, friends: { incoming: () => 0, online: () => 0, poll: () => {} } } : null;
    const handle = mountMainMenu(d.root, fakePorts<MainMenuPorts>({ cloud: cloud as unknown as MainMenuPorts['cloud'], session: { profile: null, stats: {} },
      query: { features: { inventory: on, replays: on, achievements: on, quests: on, progression: on } }, actions: {}, router: { show: vi.fn(), onShown() {} }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) }));
    // The fake DOM starts every node hidden; the markup does not hide this one.
    d.get('m-inv1').hidden = false; handle.render();
    const dock = d.get('m-dock');
    expect([dock.style['--dock-left'], dock.style['--dock-right']]).toEqual([left, right]);
    expect(dock.classList.contains('bare') ? 'bare' : '').toBe(dockless);
  });
  it('opens the wardrobe New tab from the gold balance', () => {
    const m = mount(); m.d.get('m-gold').fire('click');
    expect(m.openWardrobe).toHaveBeenCalledWith({ tab: 'featured' });
    expect(m.d.html()).not.toContain('id="m-shop1"');
    expect(m.d.html()).toMatch(/<button[^>]*id="m-gold"/);
  });
  it('names the gold button with the balance and the wardrobe it opens (#2296)', () => {
    const m = mount();
    expect(m.d.get('m-gold').attrs.get('aria-label')).toMatch(/^245 Gold, Umkleide$/);
  });
  it('shows the version above the logo, copied from the page-level label (#1232)', () => {
    const d = dom(); d.get('version').textContent = 'v9.9.9';
    mountMainMenu(d.root, fakePorts<MainMenuPorts>({ session: { profile: null, stats: {} }, query: { features: {} }, actions: {}, router: { show: vi.fn(), onShown() {} }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) }));
    expect(d.get('m-version').textContent).toBe('v9.9.9');
    expect(d.html().indexOf('id="m-version"')).toBeLessThan(d.html().indexOf('class="logo'));
  });
  it('opens Goals from its entry', () => {
    const m = mount(); m.d.get('m-quests').fire('click');
    expect(m.showQuests).toHaveBeenCalledWith('menu', expect.anything());
  });
  describe('3176 the mark on Goals: coin, then the open quests, then the check', () => {
    const quest = (id: string, progress: number, receipt?: string): QuestInstance => ({ id, typeId: 'D02', slot: 'A', progress, target: 10, gold: 5, distinct: [], params: {}, ...(receipt ? { receipt } : {}) });
    const paid = (id: string): QuestInstance => quest(id, 10, `quest:${id}`);
    /** The menu with one board; `show` changes the quests and the receipts that still save. */
    function goals(daily: QuestInstance[], weekly: QuestInstance[], pending: string[] = []) {
      const state: QuestState = {
        schemaVersion: 1, settlementSequence: 0, zone: 'UTC', archived: [],
        daily: { key: '2026-11-18', kind: 'daily', catalogueVersion: 1, quests: daily, bonus: 'quest:bonus' },
        weekly: { key: '2026-11-16', kind: 'weekly', catalogueVersion: 1, quests: weekly },
      };
      let update = () => {}, shown: QuestState | null = state;
      const m = mount({ id: 'p', inventory: [] }, {
        view: () => ({ state: shown, status: 'saved', pendingReceiptIds: pending }),
        subscribe: listener => { update = () => listener(); return () => {}; },
        refresh: async () => {}, retry: async () => {}, claim: async () => 0,
      });
      const badge = m.d.get('m-quests-badge'), entry = m.d.get('m-quests');
      return {
        m, st: (m.ctx.session.stats as Record<string, ReturnType<typeof newProfileStats>>).p!,
        show(next: { daily?: QuestInstance[]; weekly?: QuestInstance[]; pending?: string[]; none?: boolean }) {
          state.daily.quests = next.daily ?? state.daily.quests; state.weekly.quests = next.weekly ?? state.weekly.quests;
          pending = next.pending ?? []; shown = next.none ? null : state;
          update();
        },
        /** What the entry shows: the kind of mark, its number (none on a drawing) and the name of the button. */
        look: () => ({ mark: badge.hidden ? null : badge.className, number: !badge.hidden && /^\d+$/.test(badge.innerHTML) ? badge.innerHTML : null, name: entry.attrs.get('aria-label') ?? null }),
      };
    }
    const named = (text: string): string => `${t('quests.title')} · ${text}`;

    it('shows a coin without a number while a quest or an achievement has gold, before the open quests', () => {
      const g = goals([quest('a', 10), quest('b', 0)], [quest('c', 10)]);
      expect(g.look()).toEqual({ mark: 'gold', number: null, name: named(t('quests.claimCount', { n: 2 })) });
      expect(g.m.d.get('m-quests-badge').innerHTML).toBe(GOLD_COIN);
      g.st.wins = 1;
      g.show({ daily: [paid('a'), quest('b', 0)], weekly: [paid('c')] });
      expect(g.look()).toEqual({ mark: 'gold', number: null, name: named(t('quests.claimCount', { n: 1 })) });
    });
    it('counts the quests of today and this week that are not finished', () => {
      const g = goals([paid('a'), quest('b', 9)], [quest('c', 0), quest('d', 0)]);
      expect(g.look()).toEqual({ mark: 'open', number: '3', name: named(t('quests.openCount', { n: 3 })) });
      g.show({ daily: [paid('a'), paid('b')], weekly: [paid('c'), quest('d', 0)] });
      expect(g.look()).toEqual({ mark: 'open', number: '1', name: named(t('quests.openCount', { n: 1 })) });
    });
    it('shows the check only once every reward is saved', () => {
      const g = goals([paid('a')], [paid('b')], ['quest:b']);
      expect(g.look()).toEqual({ mark: 'saving', number: null, name: named(t('quests.pending')) });
      expect(g.m.d.get('m-quests-badge').innerHTML).not.toContain('quest-check');
      g.show({ pending: [] });
      expect(g.look()).toEqual({ mark: 'done', number: null, name: named(t('quests.allDone')) });
      expect(g.m.d.get('m-quests-badge').innerHTML).toContain('quest-check');
    });
    it('does not count an event quest whose event is over, and lets it not hold back the check (#1586)', () => {
      const over: QuestInstance = { ...quest('e', 1), typeId: 'W15', params: { eventWeek: '2025-11-24' } };
      const g = goals([paid('a')], [over]);
      expect(g.look().mark).toBe('done');
      g.show({ weekly: [over, quest('d', 0)] });
      expect(g.look()).toMatchObject({ mark: 'open', number: '1' });
    });
    it('has no mark while the board loads, without a profile and in Purist', () => {
      const g = goals([quest('a', 0)], []);
      g.show({ none: true });
      expect(g.look()).toEqual({ mark: null, number: null, name: null });
      g.show({});
      expect(g.look().mark).toBe('open');
      (g.m.ctx.query.features as { quests: boolean }).quests = false; g.m.handle.render();
      expect(g.look()).toEqual({ mark: null, number: null, name: null });
      (g.m.ctx.query.features as { quests: boolean }).quests = true;
      Object.assign(g.m.ctx.session, { profile: null }); g.m.handle.render();
      expect(g.look()).toEqual({ mark: null, number: null, name: null });
    });
  });
});

describe('1406 achievement claims on the home entry', () => {
  it('shows the coin for achievements with gold to claim and names their number; hidden at 0, without a profile and in purist mode', () => {
    const m = mount();
    const st = (m.ctx.session.stats as Record<string, ReturnType<typeof newProfileStats>>).p!;
    const badge = m.d.get('m-quests-badge'), entry = m.d.get('m-quests');
    m.handle.render();
    expect(badge.hidden).toBe(true);
    Object.assign(st, { wins: 20, games: 10 });   // wins and games each have open tiers
    m.handle.render();
    expect(badge.hidden).toBe(false);
    expect(badge.className).toBe('gold');
    expect(badge.innerHTML).toBe(GOLD_COIN);
    expect(entry.attrs.get('aria-label')).toBe(`${t('quests.title')} · ${t('quests.claimCount', { n: 2 })}`);
    st.achClaims = { wins: 2 };
    m.handle.render();
    expect(entry.attrs.get('aria-label')).toContain(t('quests.claimCount', { n: 1 }));
    (m.ctx.query.features as { progression: boolean }).progression = false;
    m.handle.render();
    expect(badge.hidden).toBe(true);
  });
});

describe('3080 Again: the last played mode in one tap', () => {
  function played(mode: 'bot' | '2p' | 'bots' | 'online' | 'tournament' | 'career' | 'event' | null, more: { phone?: boolean; purist?: boolean; open?: boolean } = {}) {
    const m = mount();
    Object.assign(m.ctx, { career: { start: vi.fn(), open: vi.fn() } });
    Object.assign(m.ctx.query.features, { career: !more.purist });
    if (more.phone) Object.assign(m.ctx, { deviceEnv: () => ({ coarseOnly: true, shortSide: 390, gamepads: 0 }) });
    if (more.open) Object.assign(m.ctx, { openMatch: { view: () => ({ state: 'open' }) } });
    Object.assign(m.ctx.session, { lastPlayedMode: mode });
    m.handle.render();
    return { ...m, button: m.d.get('m-again') };
  }
  it.each([null, 'event'] as const)('is not there after %s', mode => {
    expect(played(mode).button.hidden).toBe(true);
  });
  it.each([['bot', 'Gegen Bot'], ['2p', '1 gegen 1'], ['bots', 'Bot vs Bot'], ['online', 'Online'], ['tournament', 'Turnier'], ['career', 'Karriere']] as const)('names %s and repeats it', (mode, name) => {
    const m = played(mode);
    expect(m.button.hidden).toBe(false);
    expect(m.d.get('m-again-text').textContent).toBe(`Nochmal: ${name}`);
    m.button.fire('click');
    expect(m.playAgain).toHaveBeenCalledOnce();
  });
  it('is not there when the mode cannot be played: 2 Players on a phone, Career in Purist', () => {
    expect(played('2p', { phone: true }).button.hidden).toBe(true);
    expect(played('career', { purist: true }).button.hidden).toBe(true);
    expect(played('bot', { phone: true, purist: true }).button.hidden).toBe(false);
  });
  it('is locked with the reason while another match is open; the tap still reaches the action, which tells it', () => {
    const m = played('2p', { open: true });
    expect(m.button.attrs.get('aria-disabled')).toBe('true');
    expect(m.button.title).toBe(t('screens.menu.openMatchBlocked'));
    m.button.fire('click');
    expect(m.playAgain).toHaveBeenCalledOnce();
  });
});

describe('2160 first PLAY of a new player', () => {
  function play(firstMatch: 'due' | 'playing' | null) {
    const m = mount();
    const start = vi.fn(), open = vi.fn();
    Object.assign(m.ctx, { career: { start, open } });
    Object.assign(m.ctx.session, { purist: false, firstMatch });
    m.d.get('m-playbig').fire('click');
    return { ...m, start };
  }
  it('starts the first career match, an Easy one-set bot, without the play screen', () => {
    const { start, modeSelect, ctx } = play('due');
    expect(start).toHaveBeenCalledWith(careerState(0).next!.id);
    expect(careerState(0).next!.level).toBe(0);
    expect(modeSelect.render).not.toHaveBeenCalled();
    expect(ctx.router.show).not.toHaveBeenCalledWith('m-sub');
  });
  it.each(['playing', null] as const)('opens the play screen as before once the first match started (%s)', firstMatch => {
    const { start, modeSelect, ctx } = play(firstMatch);
    expect(start).not.toHaveBeenCalled();
    expect(modeSelect.render).toHaveBeenCalled();
    expect(ctx.router.show).toHaveBeenCalledWith('m-sub');
  });
});
