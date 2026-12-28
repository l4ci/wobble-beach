import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { QuestState } from '../../../src/config/quests';
import { newProfileStats } from '../../../src/profile/model';
import { t } from '../../../src/i18n';
import { CAREER_LENGTH } from '../../../src/data/career';
import { careerState } from '../../../src/profile/career';
import { toast } from '../../../src/ui/components/toast';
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
  const modeSelect = { render: vi.fn(), returnFocus: vi.fn(), again: vi.fn() };
  const ctx = fakePorts<MainMenuPorts>({ router: { show: vi.fn() }, screens: { modeSelect }, session: { profile, stats: { p: { ...newProfileStats(), gold: 245 } } },
    query: { itemSeasons: () => [], features: { inventory: true, replays: true, achievements: true, quests: true, progression: true } },
    quests, actions: { showQuests, openWardrobe, openReplays, openNews }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) });
  const handle = mountMainMenu(d.root, ctx);
  return { d, ctx, handle, showQuests, openWardrobe, modeSelect };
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
    const order = ['m-inv1', 'm-playbig', 'm-quests', 'm-ach1'].map(id => nav.indexOf(`id="${id}"`));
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
    ['no accounts', true, false, '1', '2', ''],
    ['purist with accounts', false, true, '1', '0', 'loose'],
    ['purist without accounts', false, false, '0', '0', 'bare'],
  ])('sizes the dock to its shown entries: %s (#2823)', (_name, on, accounts, left, right, dockless) => {
    const d = dom();
    const cloud = accounts ? { account: { view: { enabled: true, session: null } }, friends: { incoming: () => 0, online: () => 0, poll: () => {} } } : null;
    const handle = mountMainMenu(d.root, fakePorts<MainMenuPorts>({ cloud: cloud as unknown as MainMenuPorts['cloud'], session: { profile: null, stats: {} },
      query: { features: { inventory: on, replays: on, achievements: on, quests: on, progression: on } }, actions: {}, router: { show: vi.fn() }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) }));
    // The fake DOM starts every node hidden; the markup hides neither of these two.
    d.get('m-inv1').hidden = false; d.get('m-ach1').hidden = false; handle.render();
    const dock = d.get('m-dock');
    expect([dock.style['--dock-left'], dock.style['--dock-right']]).toEqual([left, right]);
    expect(['bare', 'loose'].filter(c => dock.classList.contains(c)).join()).toBe(dockless);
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
    mountMainMenu(d.root, fakePorts<MainMenuPorts>({ session: { profile: null, stats: {} }, query: { features: {} }, actions: {}, router: { show: vi.fn() }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) }));
    expect(d.get('m-version').textContent).toBe('v9.9.9');
    expect(d.html().indexOf('id="m-version"')).toBeLessThan(d.html().indexOf('class="logo'));
  });
  it('opens the quest list from the Quests entry', () => {
    const m = mount(); m.d.get('m-quests').fire('click');
    expect(m.showQuests).toHaveBeenCalledWith('menu', expect.anything());
  });
  it('keeps the badge saving until every receipt is credited and updates on subscription', () => {
    const state: QuestState = {
      schemaVersion: 1, settlementSequence: 0, zone: 'UTC', archived: [],
      daily: { key: '2026-11-18', kind: 'daily', catalogueVersion: 1, quests: [{ id: 'q', typeId: 'D02', slot: 'A', progress: 10, target: 10, gold: 5, distinct: [], params: {}, receipt: 'quest:q' }] },
      weekly: { key: '2026-11-16', kind: 'weekly', catalogueVersion: 1, quests: [] },
    };
    let pending = ['quest:q'];
    let update = () => {};
    const m = mount({ id: 'p', inventory: [] }, {
      view: () => ({ state, status: 'saved', pendingReceiptIds: pending }),
      subscribe: listener => { update = () => listener(); return () => {}; },
      refresh: async () => {}, retry: async () => {}, claim: async () => 0,
    });
    expect(m.d.get('m-quests').innerHTML).toContain('class="quest-saving"');
    expect(m.d.get('m-quests').innerHTML).not.toContain('class="quest-check"');
    pending = [];
    update();
    expect(m.d.get('m-quests').innerHTML).toContain('class="quest-check"');
    expect(m.d.get('m-quests').innerHTML).not.toContain('class="quest-saving"');
  });
  it('colours the quests badge by meaning: gold for gold to collect, red for open quests, the check when all are paid (#1680)', () => {
    const quest = (id: string, progress: number, receipt?: string) => ({ id, typeId: 'D02' as const, slot: 'A' as const, progress, target: 10, gold: 5, distinct: [], params: {}, ...(receipt ? { receipt } : {}) });
    const state: QuestState = {
      schemaVersion: 1, settlementSequence: 0, zone: 'UTC', archived: [],
      daily: { key: '2026-11-18', kind: 'daily', catalogueVersion: 1, quests: [quest('a', 10), quest('b', 0)] },
      weekly: { key: '2026-11-16', kind: 'weekly', catalogueVersion: 1, quests: [] },
    };
    let update = () => {};
    const m = mount({ id: 'p', inventory: [] }, {
      view: () => ({ state, status: 'saved', pendingReceiptIds: [] }),
      subscribe: listener => { update = () => listener(); return () => {}; },
      refresh: async () => {}, retry: async () => {}, claim: async () => 0,
    });
    const badge = () => /<span id="m-quests-badge"[^>]*>[^<]*/.exec(m.d.get('m-quests').innerHTML)![0];
    // One quest to collect while another is still open: gold, counting the claim.
    expect(badge()).toMatch(/class="gold"[^>]*>1$/);
    state.daily.quests[0] = quest('a', 10, 'quest:a');
    update();
    // Nothing to collect, one quest open: red (no class), counting the open quest.
    expect(badge()).not.toContain('class=');
    expect(badge()).toMatch(/>1$/);
    state.daily.quests[1] = quest('b', 10, 'quest:b');
    update();
    expect(badge()).toContain('class="done"');
  });
});


describe('1406 achievement claims on the home entry', () => {
  it('badges the number of achievements with gold to claim and names it; hidden at 0, without a profile and in purist mode', () => {
    const m = mount();
    const st = (m.ctx.session.stats as Record<string, ReturnType<typeof newProfileStats>>).p!;
    const badge = m.d.get('m-ach1-badge'), entry = m.d.get('m-ach1');
    m.handle.render();
    expect(badge.hidden).toBe(true);
    Object.assign(st, { wins: 20, games: 10 });   // wins and games each have open tiers
    m.handle.render();
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe('2');
    // The count is gold to collect, so the badge is gold (#1680).
    expect(m.d.html()).toMatch(/<span id="m-ach1-badge" class="gold"/);
    expect(entry.attrs.get('aria-label')).toBe(`${t('menu.main.achievements')} · ${t('screens.ach.openClaims', { n: 2 })}`);
    st.achClaims = { wins: 2 };
    m.handle.render();
    expect(badge.textContent).toBe('1');
    (m.ctx.query.features as { progression: boolean }).progression = false;
    m.handle.render();
    expect(badge.hidden).toBe(true);
  });
});

describe('3080 Again: the last played mode in one tap', () => {
  const COUNTS = { bot: 0, online: 0, '2p': 0, tournament: 0, bots: 0, event: 0, career: 0 };
  function played(mode: keyof typeof COUNTS | null, more: { phone?: boolean; purist?: boolean; open?: boolean; profile?: object | null; careerStep?: number } = {}) {
    const m = mount(more.profile);
    const start = vi.fn(), open = vi.fn();
    Object.assign(m.ctx, { career: { start, open } });
    Object.assign(m.ctx.query.features, { career: !more.purist });
    if (more.phone) Object.assign(m.ctx, { deviceEnv: () => ({ coarseOnly: true, shortSide: 390, gamepads: 0 }) });
    if (more.open) Object.assign(m.ctx, { openMatch: { view: () => ({ state: 'open' }) } });
    Object.assign(m.ctx.session, { lastPlayedMode: mode, playCounts: mode ? { ...COUNTS, [mode]: 1 } : COUNTS });
    m.ctx.session.stats.p!.careerStep = more.careerStep ?? 0;
    m.handle.render();
    return { ...m, start, open, button: m.d.get('m-again') };
  }
  it('is not there for a player without a match', () => {
    expect(played(null).button.hidden).toBe(true);
  });
  it.each([['bot', 'Gegen Bot'], ['2p', '2 Spieler'], ['bots', 'Bot vs Bot'], ['online', 'Online'], ['tournament', 'Turnier']] as const)('names %s and hands it to the play screen', (mode, name) => {
    const m = played(mode);
    expect(m.button.hidden).toBe(false);
    expect(m.d.get('m-again-text').textContent).toBe(`Nochmal: ${name}`);
    m.button.fire('click');
    expect(m.modeSelect.again).toHaveBeenCalledExactlyOnceWith(mode);
    expect(m.start).not.toHaveBeenCalled();
  });
  it('starts the next career opponent', () => {
    const m = played('career', { careerStep: 2 });
    expect(m.d.get('m-again-text').textContent).toBe('Nochmal: Karriere');
    m.button.fire('click');
    expect(m.start).toHaveBeenCalledExactlyOnceWith(careerState(2).next!.id);
    expect(m.modeSelect.again).not.toHaveBeenCalled();
  });
  it.each([['without a profile', { profile: null }], ['once the ladder is done', { careerStep: CAREER_LENGTH }]] as const)('opens the career screen %s', (_name, more) => {
    const m = played('career', more);
    m.button.fire('click');
    expect(m.open).toHaveBeenCalledOnce();
    expect(m.start).not.toHaveBeenCalled();
  });
  it('is not there when the mode cannot be played: 2 Players on a phone, Career in Purist', () => {
    expect(played('2p', { phone: true }).button.hidden).toBe(true);
    expect(played('career', { purist: true }).button.hidden).toBe(true);
    expect(played('bot', { phone: true, purist: true }).button.hidden).toBe(false);
  });
  it.each(['bot', 'career', 'online', '2p', 'tournament'] as const)('gives the reason and starts nothing while another match is open: %s', mode => {
    vi.mocked(toast).mockClear();
    const m = played(mode, { open: true });
    expect(m.button.attrs.get('aria-disabled')).toBe('true');
    expect(m.button.title).toBe(t('screens.menu.openMatchBlocked'));
    m.button.fire('click');
    expect(toast).toHaveBeenCalledExactlyOnceWith(t('screens.menu.openMatchBlocked'));
    expect(m.start).not.toHaveBeenCalled(); expect(m.modeSelect.again).not.toHaveBeenCalled();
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
