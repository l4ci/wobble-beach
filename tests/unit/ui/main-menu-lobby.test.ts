import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { UiContext } from '../../../src/ui/context';
import type { QuestState } from '../../../src/config/quests';
import { newProfileStats } from '../../../src/profile/model';
import { t } from '../../../src/i18n';
import { CAREER_LENGTH } from '../../../src/data/career';
import { careerState } from '../../../src/profile/career';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

/** Same fake DOM as the wardrobe tests: ids found in inserted HTML become nodes. */
function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  let html = '';
  function node() {
    const listeners = new Map<string, () => void>();
    const classes = new Set<string>();
    return { appendChild() {}, remove() {}, hidden: true, disabled: false, textContent: '', innerHTML: '', style: { display: '' }, title: '', dataset: {},
      classes, classList: { toggle: (c: string, on?: boolean) => { if (on) classes.add(c); else classes.delete(c); } },
      attrs: new Map<string, string>(), setAttribute(name: string, value: string) { this.attrs.set(name, value); }, removeAttribute() {},
      addEventListener: (event: string, handler: () => void) => listeners.set(event, handler), fire: (event: string) => listeners.get(event)?.(),
      querySelectorAll: () => [], querySelector: () => node(), insertAdjacentHTML: (_p: string, h: string) => { html += h; for (const m of h.matchAll(/id="([^"]+)"/g)) get(m[1]); } };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  vi.stubGlobal('document', { createElement: node, addEventListener() {}, getElementById: get, querySelector: () => null });
  return { get, html: () => html, root: node() as unknown as HTMLElement };
}
function mount(profile: object | null = { id: 'p', inventory: [] }, quests?: UiContext['quests'], quickButtons = false) {
  const d = dom();
  let quickWrites = 0;
  if (quickButtons) {
    const buttons = ['quick-last', 'quick-most'].map(id => {
      const button = d.get(id);
      let stored = '';
      Object.defineProperty(button, 'innerHTML', {
        get: () => stored.replace(/<(path|rect|circle)([^>]*?)\/>/g, '<$1$2></$1>'),
        set: (value: string) => { stored = value; quickWrites++; },
      });
      return button;
    });
    Object.defineProperty(d.get('m-step1'), 'querySelectorAll', { value: (selector: string) => selector === '.home-quick [data-quick]' ? buttons : [] });
  }
  const showQuests = vi.fn(), openShop = vi.fn(), openWardrobe = vi.fn(), openReplays = vi.fn(), openNews = vi.fn();
  const modeSelect = { render: vi.fn(), returnFocus: vi.fn() };
  const ctx = { admin: undefined, router: { show: vi.fn() }, screens: { modeSelect }, session: { profile, stats: { p: { ...newProfileStats(), gold: 245 } } },
    query: { itemSeasons: () => [], features: { inventory: true, replays: true, achievements: true, quests: true, shop: true, progression: true } },
    quests, actions: { showQuests, openShop, openWardrobe, openReplays, openNews }, deviceEnv: () => ({ hasFine: true, hasCoarse: false, gamepads: [] }) } as unknown as UiContext;
  const handle = mountMainMenu(d.root, ctx);
  return { d, ctx, handle, showQuests, openShop, openWardrobe, modeSelect, quickWrites: () => quickWrites };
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
    const order = ['m-inv1', 'm-shop1', 'm-playbig', 'm-quests', 'm-ach1'].map(id => nav.indexOf(`id="${id}"`));
    expect(order.every(i => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it('shows exactly the three quick-play chips of the mockup: bot, the event, online', () => {
    const html = mount().d.html();
    expect([...html.matchAll(/data-quick="([^"]+)"/g)].map(m => m[1])).toEqual(['bot', 'online']);
    expect(html).toContain('id="m-event"');
  });
  it('the online chip opens the play screen on the Online card\'s Quick-Match and starts no search (#1426)', () => {
    const m = mount(undefined, undefined, true);
    const online = m.d.get('quick-most');
    expect(online.dataset).toMatchObject({ quick: 'online' });
    online.fire('click');
    expect(m.modeSelect.returnFocus).toHaveBeenCalledExactlyOnceWith('oc-quick');
    expect(m.ctx.router.show).toHaveBeenCalledExactlyOnceWith('m-sub');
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
  it('opens the wardrobe New tab from the gold balance', () => {
    const m = mount(); m.d.get('m-gold').fire('click');
    expect(m.openWardrobe).toHaveBeenCalledWith({ tab: 'featured' });
    expect(m.openShop).not.toHaveBeenCalled();
    expect(m.d.html()).toMatch(/<button[^>]*id="m-gold"/);
  });
  it('names the gold button with the balance and the wardrobe it opens (#2296)', () => {
    const m = mount();
    expect(m.d.get('m-gold').attrs.get('aria-label')).toMatch(/^245 Gold, Umkleide$/);
  });
  it('shows the version above the logo, copied from the page-level label (#1232)', () => {
    const d = dom(); d.get('version').textContent = 'v9.9.9';
    mountMainMenu(d.root, { session: { profile: null, stats: {} }, query: { features: {} }, actions: {}, router: { show: vi.fn() }, deviceEnv: () => ({ hasFine: true, hasCoarse: false, gamepads: [] }) } as unknown as UiContext);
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


it('keeps quick-chip children during an unchanged rerender even when the browser normalizes SVG markup', () => {
  const m = mount(undefined, undefined, true);
  const writes = m.quickWrites();
  expect(writes).toBe(2);
  m.handle.render();
  expect(m.quickWrites()).toBe(writes);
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

describe('1839 Career in the quick play row', () => {
  /** Career last played; the click starts the next opponent or, with none startable, opens the career screen. */
  function career(profile: object | null, careerStep: number) {
    const m = mount(profile, undefined, true);
    const start = vi.fn(), open = vi.fn();
    Object.assign(m.ctx, { career: { start, open } });
    Object.assign(m.ctx.query.features, { career: true });
    Object.assign(m.ctx.session, { lastPlayedMode: 'career', playCounts: { bot: 0, online: 0, '2p': 0, tournament: 0, bots: 0, event: 0, career: 1 } });
    m.ctx.session.stats.p!.careerStep = careerStep;
    m.handle.render();
    const button = m.d.get('quick-last');
    expect(button.dataset).toMatchObject({ quick: 'career' });
    button.fire('click');
    return { start, open };
  }
  it('starts the next career opponent, the one the Career card names', () => {
    const { start, open } = career({ id: 'p', inventory: [] }, 0);
    expect(start).toHaveBeenCalledExactlyOnceWith('sunny');
    expect(open).not.toHaveBeenCalled();
  });
  it('opens the career screen without a profile', () => {
    const { start, open } = career(null, 0);
    expect(open).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });
  it('opens the career screen once the ladder is done', () => {
    const { start, open } = career({ id: 'p', inventory: [] }, CAREER_LENGTH);
    expect(open).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });
  it('does not offer Career in Purist, where the career screen cannot open', () => {
    const m = mount(undefined, undefined, true);
    Object.assign(m.ctx, { career: { start: vi.fn(), open: vi.fn() } });
    Object.assign(m.ctx.query.features, { career: false });
    Object.assign(m.ctx.session, { lastPlayedMode: 'career', playCounts: { bot: 0, online: 0, '2p': 0, tournament: 0, bots: 0, event: 0, career: 4 } });
    m.handle.render();
    expect([m.d.get('quick-last').dataset, m.d.get('quick-most').dataset]).toMatchObject([{ quick: 'bot' }, { quick: 'online' }]);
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
