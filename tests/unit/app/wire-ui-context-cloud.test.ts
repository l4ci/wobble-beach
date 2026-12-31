import { afterEach, describe, expect, it, vi } from 'vitest';

import type { buildUiContext as BuildUiContext } from '../../../src/app/wire/ui-context';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { playtestRules } from '../../../src/game/playtest';
import { ruleInputs } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';

// The wiring hands every account-bound port to the screens as one `cloud` object (#2227). The services behind the ports
// are doubles; only the shape and the economy rule are in question.
const app = createAppState({ createFxState, rng: seededRng(1) });
const view = () => ({ status: 'off', reply: null });
const stub = (extra: object = {}) => extra as never;

function inputs(economy: object | null, identity: object = {}) {
  const service = { view: view(), refresh: vi.fn(), loadAccounts: vi.fn(), connect: vi.fn() };
  return {
    core: {
      host: { app, S: app.session, blobs: [], twoHumans: () => false, nameOf: () => '', replayService: stub(), accountCloud: null, deviceRepo: stub() },
      persistence: { saveSettings: async () => ({ ok: true }) },
      quests: { quests: stub() },
      profiles: { inputSelection: vi.fn(), runningStats: vi.fn(), profileById: vi.fn(), profileAt: vi.fn(), profileActions: stub(), recentUnlocks: stub(), buySet: vi.fn(), equipSet: vi.fn(), claimQuest: vi.fn() },
    },
    destination: stub({ dest: { view: {} } }),
    account: {
      accountNudge: stub(), adminService: service, identity: stub({ view: { status: 'idle', session: null }, ...identity }), account: { ready: true }, saveConflictGate: stub(),
      board: stub({ view: vi.fn() }), leaderboard: stub({ view: vi.fn() }), publicProfiles: stub({ read: vi.fn() }), friends: stub({ view: vi.fn(), send: vi.fn() }),
      rating: stub({ read: vi.fn() }), economy: economy as never, achievementRewards: stub(), referralUi: stub({ view: vi.fn() }), referralOffer: stub(),
    },
    match: { session: stub(), deps: stub(), matchAdmissionSlot: { bind: vi.fn() } },
    online: { online: stub({ service: null }), onlineActions: stub(), eventNow: () => 0 },
    routing: { router: stub(), home: stub(), screenNav: stub(), wardrobe: stub(), setPurist: vi.fn(), replayViewer: stub(), replayState: { loading: false } },
    menuScreens: stub(), profileScreens: stub({ career: { open: vi.fn() } }), input: stub(), navigation: stub({ navigation: {} }), menu: stub(),
  } as unknown as Parameters<typeof BuildUiContext>[0];
}

/** The UI device module reads `document` while it loads, so the wiring loads under a stub. */
async function build(economy: object | null, identity?: object) {
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, getElementById: () => ({}) });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  const { buildUiContext } = await import('../../../src/app/wire/ui-context');
  return buildUiContext(inputs(economy, identity)).uiCtx;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('2227 the UI context holds the account-bound ports as one cloud object', () => {
  it('ports present: all of them sit under `cloud`, none at the top of the context', async () => {
    const uiCtx = await build(null);
    expect(Object.keys(uiCtx.cloud ?? {}).sort()).toEqual(['account', 'admin', 'board', 'friendOffer', 'friends', 'leaderboard', 'publicProfiles', 'rating', 'referrals']);
    for (const name of ['account', 'admin', 'board', 'leaderboard', 'publicProfiles', 'friends', 'friendOffer', 'referrals', 'rating', 'economy']) expect(uiCtx).not.toHaveProperty(name);
  });

  it('3167 the screens get the leaderboard service itself', async () => {
    vi.stubGlobal('document', { hidden: false, addEventListener() {}, getElementById: () => ({}) });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
    const { buildUiContext } = await import('../../../src/app/wire/ui-context');
    const h = inputs(null);
    expect(buildUiContext(h).uiCtx.cloud!.leaderboard).toBe(h.account.leaderboard);
  });

  it('tells the screen when the service dropped a sign-in mail (#2780)', async () => {
    const uiCtx = await build(null, { requestLink: async () => false });
    expect(await uiCtx.cloud!.account.actions.requestLink('player@example.com')).toBe(false);
  });

  it('the economy port rides on the cloud object only while an economy service exists', async () => {
    const economy = { shown: () => null, mode: () => 'local', offline: () => false, unconfirmed: () => false, busy: () => false };
    expect((await build(economy)).cloud?.economy?.mode?.('p')).toBe('local');
    expect((await build(null)).cloud).not.toHaveProperty('economy');
  });
});

describe('2687 who can hold own sets', () => {
  type Account = Parameters<typeof import('../../../src/app/wire/ui-context').outfitState>[0];
  const account = (o: { ready?: boolean; enabled?: boolean; session?: object | null; scope?: string | null; status?: string }) =>
    ({ ready: o.ready ?? true, view: { enabled: o.enabled ?? true, session: o.session ?? null }, saves: { view: { scope: o.scope ?? null, status: o.status ?? 'ready' } } }) as unknown as Account;
  it.each([
    ['a signed-in player whose save belongs to the account', { session: {}, scope: 'a' }, 'on'],
    ['the same player offline', { scope: 'a' }, 'on'],
    ['a player without an account', {}, 'signed-out'],
    ['a deleted account whose save stays on the device', { scope: 'a', status: 'disabled' }, 'signed-out'],
    ['a new sign-in before that save is joined again', { session: {}, scope: 'a', status: 'disabled' }, 'signed-out'],
    ['a session whose save is not joined yet', { session: {} }, 'off'],
    ['the first session read without an answer', { ready: false }, 'off'],
    ['a game without accounts', { enabled: false }, 'off'],
  ] as const)('%s', async (_name, state, expected) => {
    await build(null);
    const { outfitState } = await import('../../../src/app/wire/ui-context');
    expect(outfitState(account(state))).toBe(expected);
  });

  it('paints an open wardrobe once for each change of the answer', async () => {
    const { followOutfitState } = await import('../../../src/app/wire/ui-context');
    let state: 'on' | 'signed-out' | 'off' = 'off';
    const wardrobe = { el: { hidden: false }, render: vi.fn() }, follow = followOutfitState(() => state, wardrobe);
    follow(); expect(wardrobe.render).not.toHaveBeenCalled();
    state = 'signed-out'; follow(); follow(); expect(wardrobe.render).toHaveBeenCalledTimes(1);
    wardrobe.el.hidden = true; state = 'on'; follow(); expect(wardrobe.render).toHaveBeenCalledTimes(1);
  });

  it('refuses to save without an account', async () => {
    const { outfits } = await build(null);
    outfits!.save(0);   // the profile service is a double without `saveOutfit`: a call would throw
    expect(outfits!.state()).not.toBe('on');
  });
});

describe('3065 a playtest starts with the active numbers', () => {
  const starts = ['bot', 'quick', 'friend'] as const;
  async function card() {
    vi.stubGlobal('document', { hidden: false, addEventListener() {}, getElementById: () => ({}) });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
    const { buildUiContext } = await import('../../../src/app/wire/ui-context');
    const begun: [string, unknown][] = [], numbers = { ...MOVES_STANDARD, spikePower: 1.2 }, page = { shown: 'm-playtest' };
    const h = inputs(null), S = app.session; S.playtestNumbers = MOVES_STANDARD;
    Object.assign(h.routing, { router: { visible: () => page.shown } });
    Object.assign(h.menuScreens, { onlineStatus: { open() {} } });
    const lazy = { ready: async (_id: string) => {} };
    Object.assign(h.profileScreens, { lazy });
    Object.assign(h.match, { session: { openClosesStart: () => false, startMatch: () => { begun.push(['bot', ruleInputs(S).moves]); } } });
    Object.assign(h.online, { onlineActions: { quick: () => { begun.push(['quick', playtestRules(S).moves]); }, host: (rules: { moves?: unknown }) => { begun.push(['friend', rules.moves]); } } });
    const port = buildUiContext(h).uiCtx.playtest!;
    let answer = () => {};
    const refresh = vi.fn(() => new Promise<void>(resolve => { answer = () => { S.playtestNumbers = numbers; resolve(); }; }));
    port.feedback = { refresh } as never;
    return { begun, numbers, page, refresh, port, lazy, answer: async () => { answer(); await new Promise(done => { setTimeout(done); }); },
      press: (how: typeof starts[number]) => { if (how === 'bot') port.startBot(1); else port.online![how](); } };
  }
  it.each(starts)('%s from the PLAY panel: the card is loaded before the match, so its way back finds the panel (#3084)', async how => {
    const c = await card(), order: string[] = []; c.page.shown = 'm-sub';
    c.lazy.ready = async id => { order.push(`${id} ${c.begun.length}`); };
    c.port.load = async () => { order.push('code'); };
    c.press(how); await new Promise(done => { setTimeout(done); }); await c.answer();
    expect(order).toEqual(['m-playtest 0', 'code']);
    expect(c.begun).toEqual([[how, c.numbers]]);
  });
  it.each(starts)('%s: waits for the answer, plays its numbers, and a second tap starts nothing', async how => {
    const c = await card(); c.press(how); c.press(how);
    expect([c.refresh.mock.calls.length, c.begun]).toEqual([1, []]);
    await c.answer();
    expect(c.begun).toEqual([[how, c.numbers]]);
  });
  it.each(starts)('%s: starts nothing when the player left the card meanwhile', async how => {
    const c = await card(); c.press(how); c.page.shown = 'm-step1'; await c.answer();
    expect(c.begun).toEqual([]);
  });
});
