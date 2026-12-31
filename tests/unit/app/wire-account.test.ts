import { afterEach, expect, it, vi } from 'vitest';

import { buildAccount, startAccount } from '../../../src/app/wire/account';
import { late } from '../../../src/app/late';
import { setLang } from '../../../src/i18n';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { ReplayStore } from '../../../src/storage/replay-store';
import { ReplayService } from '../../../src/app/replay-service';
import type { AppCore } from '../../../src/app/core';
import type { Profile } from '../../../src/config/types';
import { openClaimCount } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';

// Host is the browser boundary: real state and replay service, no account cloud. The account, admin and replay services stay real.
const values = new Map<string, string>();
const replayService = new ReplayService(new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } }));
// `app`: the presence wiring reads the match state from it once a second (#2327).
const app = createAppState({ createFxState, rng: seededRng(1) });
const core = {
  host: { app, S: app.session, accountCloud: null, inIdleMenu: () => true, replayService },
  persistence: { saveSettings: async () => ({ ok: true }) },
  boardHook: { run: null },
  connectServer: vi.fn(),
} as unknown as AppCore;

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('constructs an independent account group, retaining a consumed grant without signing in', () => {
  vi.useFakeTimers();
  vi.stubGlobal('location', new URL('https://game.test/?room=ABCD#account-token=secret&account-hint=player'));
  const replaceState = vi.fn();
  vi.stubGlobal('history', { state: null, replaceState });
  vi.stubGlobal('document', { hidden: false, addEventListener() {} });
  const visits = { visits: { registered: vi.fn(), matchStart() {}, matchEnd() {} } };
  const menuScreens = { mainMenu: { el: { hidden: true }, render: vi.fn() }, modeSelect: { el: { hidden: true }, render() {} } };
  const profileScreens = {
    career: { el: { hidden: true }, render() {} },
    profileScreen: { renderBoard() {} }, cupScreen: { el: { hidden: true }, render() {} }, feedbackScreen: { el: { hidden: true }, render() {} }, accountScreen: { el: { hidden: false }, render: vi.fn(), show() {} }, playerScreen: { el: { hidden: true }, render() {} }, ownProfileScreen: { el: { hidden: true } as HTMLElement, render() {} }, adminScreen: { render: vi.fn() },
    leaderboardScreen: { el: { hidden: true }, render() {} }, rankedChoice: { el: { hidden: true }, render() {} }, friendsScreen: { el: { hidden: true }, render() {}, open() {} },
    replays: { el: { hidden: true }, render: vi.fn() },
    saveConflict: { open() {}, close() {}, render() {}, isOpen: () => false },
    inventory: { el: { hidden: true }, render() {} }, questScreen: { el: { hidden: true }, render() {} },
  };
  const inputs = { openAlerts() {}, core, visits, menuScreens, profileScreens };
  const group = buildAccount(inputs);
  expect(group).toBeDefined();
  expect(inputs).not.toHaveProperty('identity');
  expect(group.accountLinks).toEqual({ login: 'secret', deletion: null, hint: 'player' });
  expect(group.identity.view.pendingConfirmation).toBe(true);
  expect(group.identity.view.session).toBeNull();
  expect(group.account.ready).toBe(false);
  expect(replaceState).toHaveBeenCalledWith(null, '', '/?room=ABCD');
  expect(menuScreens.mainMenu.render).not.toHaveBeenCalled();
  expect(visits.visits.registered).not.toHaveBeenCalled();
});

it('repaints the open Ranked choice when the leaderboard changes, and leaves a closed one alone (#2926)', () => {
  vi.stubGlobal('location', new URL('https://game.test/'));
  vi.stubGlobal('history', { state: null, replaceState() {} });
  vi.stubGlobal('document', { hidden: false, addEventListener() {} });
  const closed = () => ({ el: { hidden: true } as HTMLElement, render() {} });
  const rankedChoice = { el: { hidden: true }, render: vi.fn() };
  const group = buildAccount({
    openAlerts() {}, core, visits: { visits: { registered() {}, matchStart() {}, matchEnd() {} } }, menuScreens: { mainMenu: closed(), modeSelect: closed() },
    profileScreens: {
      career: closed(), profileScreen: { renderBoard() {} }, cupScreen: { el: { hidden: true }, render() {} }, feedbackScreen: closed(), accountScreen: { ...closed(), show() {} }, playerScreen: closed(), ownProfileScreen: closed(), adminScreen: { render() {} },
      leaderboardScreen: closed(), rankedChoice, friendsScreen: { ...closed(), open() {} }, replays: closed(),
      saveConflict: { open() {}, close() {}, render() {}, isOpen: () => false }, inventory: closed(), questScreen: closed(),
    },
  });
  group.leaderboard.select('global');
  expect(rankedChoice.render).not.toHaveBeenCalled();
  rankedChoice.el.hidden = false;
  group.leaderboard.select('global');
  expect(rankedChoice.render).toHaveBeenCalled();
});

it('binds the later views before identity activation and resumes a deferred admin entry after startup', async () => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_API_ORIGIN', '/api');
  vi.stubGlobal('location', new URL('https://game.test/#account-token=secret'));
  const replaceState = vi.fn();
  vi.stubGlobal('history', { state: null, replaceState });
  vi.stubGlobal('document', { hidden: false, addEventListener() {} });
  const session = { accountId: 'player', isAdmin: true, csrfToken: 'csrf' };
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (_url, init) => new Response(JSON.stringify({ ...session, firstActivation: init?.method === 'POST' }))));
  type Inputs = Parameters<typeof buildAccount>[0];
  const menuScreens = late<Inputs['menuScreens']>('menu screens');
  const profileScreens = late<Inputs['profileScreens']>('profile screens');
  const registered = vi.fn();
  const group = buildAccount({ openAlerts() {}, core, visits: { visits: { registered, matchStart() {}, matchEnd() {} } }, menuScreens: menuScreens.ref, profileScreens: profileScreens.ref });
  const renderMenu = vi.fn(), renderAccount = vi.fn();
  menuScreens.bind({ mainMenu: { el: { hidden: true }, render: renderMenu }, modeSelect: { el: { hidden: true }, render() {} } });
  profileScreens.bind({
    career: { el: { hidden: true }, render() {} },
    profileScreen: { renderBoard() {} }, cupScreen: { el: { hidden: true }, render() {} }, feedbackScreen: { el: { hidden: true }, render() {} }, accountScreen: { el: { hidden: false }, render: renderAccount, show() {} }, playerScreen: { el: { hidden: true }, render() {} }, ownProfileScreen: { el: { hidden: true } as HTMLElement, render() {} }, adminScreen: { render() {} },
    leaderboardScreen: { el: { hidden: true }, render() {} }, rankedChoice: { el: { hidden: true }, render() {} }, friendsScreen: { el: { hidden: true }, render() {}, open() {} },
    replays: { el: { hidden: true }, render() {} },
    saveConflict: { open() {}, close() {}, render() {}, isOpen: () => false },
    inventory: { el: { hidden: true }, render() {} }, questScreen: { el: { hidden: true }, render() {} },
  });
  await group.identity.confirm(); await group.identity.settled();
  expect(registered).toHaveBeenCalledOnce();
  expect(group.adminService.view.allowed).toBe(true);
  expect(replayService.signedIn()).toBe(true);
  expect(renderAccount).toHaveBeenCalled();
  // A held Admin entry opens once the account is known (the rule itself: destinations.test.ts, account-ready).
  const resumeSession = vi.fn(() => { expect(group.account.ready).toBe(true); });
  await startAccount(group, { core, mainMenu: { render: renderMenu }, resumeSession });
  expect(group.account.ready).toBe(true);
  expect(resumeSession).toHaveBeenCalledOnce();
  expect(registered).toHaveBeenCalledOnce();
  // #2521: a read that throws still resolves the held entry instead of parking it for the page life; the error still reaches the caller.
  vi.spyOn(group.identity, 'settled').mockRejectedValueOnce(new Error('settle failed'));
  const resumeAfterThrow = vi.fn(), rerenderVisible = vi.fn();
  group.account.ready = false;
  await expect(startAccount(group, { core, mainMenu: { render: renderMenu }, rerenderVisible, resumeSession: resumeAfterThrow })).rejects.toThrow('settle failed');
  expect(resumeAfterThrow).toHaveBeenCalledExactlyOnceWith(true);
  // 2542: the lookup is over even though it threw, so the Friends card stops waiting and redraws (it shows the failed read's status).
  expect(group.account.ready).toBe(true);
  expect(rerenderVisible).toHaveBeenCalledOnce();
});

it('passes the current UI language to each login email request', async () => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_API_ORIGIN', '/api');
  vi.stubGlobal('location', new URL('https://game.test/'));
  vi.stubGlobal('history', { state: null, replaceState() {} });
  vi.stubGlobal('document', { hidden: false, addEventListener() {} });
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify({ status: 'sent' }), { status: 202 }));
  vi.stubGlobal('fetch', fetch);
  const group = buildAccount({ openAlerts() {},
    core,
    visits: { visits: { registered() {}, matchStart() {}, matchEnd() {} } },
    menuScreens: { mainMenu: { el: { hidden: true }, render() {} }, modeSelect: { el: { hidden: true }, render() {} } },
    profileScreens: {
      career: { el: { hidden: true }, render() {} },
      profileScreen: { renderBoard() {} }, cupScreen: { el: { hidden: true }, render() {} }, feedbackScreen: { el: { hidden: true }, render() {} }, accountScreen: { el: { hidden: false }, render() {}, show() {} }, playerScreen: { el: { hidden: true }, render() {} }, ownProfileScreen: { el: { hidden: true } as HTMLElement, render() {} }, adminScreen: { render() {} },
      leaderboardScreen: { el: { hidden: true }, render() {} }, rankedChoice: { el: { hidden: true }, render() {} }, friendsScreen: { el: { hidden: true }, render() {}, open() {} },
      replays: { el: { hidden: true }, render() {} },
      saveConflict: { open() {}, close() {}, render() {}, isOpen: () => false },
      inventory: { el: { hidden: true }, render() {} }, questScreen: { el: { hidden: true }, render() {} },
    },
  });
  try {
    setLang('de');
    await group.identity.requestLink('player@example.com');
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ email: 'player@example.com', lang: 'de' });
    setLang('en');
    await group.identity.requestLink('player@example.com');
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ email: 'player@example.com', lang: 'en' });
  } finally { setLang('de'); }
});

it('repaints visible account surfaces on connectivity and career confirmation', () => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_API_ORIGIN', '/api');
  vi.stubGlobal('location', new URL('https://game.test/'));
  vi.stubGlobal('history', { state: null, replaceState() {} });
  vi.stubGlobal('document', { hidden: false, addEventListener() {} });
  const listeners: [string, () => void][] = [];
  const fire = (event: string) => { for (const [name, handler] of listeners) if (name === event) handler(); };
  vi.stubGlobal('window', { addEventListener: (event: string, handler: () => void) => listeners.push([event, handler]) });
  const inventory = { el: { hidden: false }, render: vi.fn() };
  const profileScreens = {
    career: { el: { hidden: false }, render: vi.fn() },
    profileScreen: { renderBoard() {} }, cupScreen: { el: { hidden: true }, render() {} }, feedbackScreen: { el: { hidden: true }, render() {} }, accountScreen: { el: { hidden: false }, render() {}, show() {} }, playerScreen: { el: { hidden: true }, render() {} }, ownProfileScreen: { el: { hidden: true } as HTMLElement, render() {} }, adminScreen: { render() {} },
    leaderboardScreen: { el: { hidden: true }, render() {} }, rankedChoice: { el: { hidden: true }, render() {} }, friendsScreen: { el: { hidden: true }, render() {}, open() {} }, replays: { el: { hidden: true }, render() {} },
    saveConflict: { open() {}, close() {}, render() {}, isOpen: () => false },
    inventory,
    questScreen: { el: { hidden: true }, render() {} },
  };
  const online = vi.fn();
  const wiredCore = { ...core, host: { ...core.host, accountCloud: { online, view: { scope: null, conflict: null } } }, profiles: { refreshProfileButton: vi.fn(), recordVerifiedCareerWin: vi.fn(() => true) } } as unknown as AppCore;
  const group = buildAccount({ openAlerts() {}, core: wiredCore, visits: { visits: { registered() {}, matchStart() {}, matchEnd() {} } }, menuScreens: { mainMenu: { el: { hidden: true }, render() {} }, modeSelect: { el: { hidden: true }, render() {} } }, profileScreens });
  fire('offline');
  expect(inventory.render).toHaveBeenCalledOnce();
  group.careerWon('original', 'sunny');
  expect(wiredCore.profiles.recordVerifiedCareerWin).toHaveBeenCalledWith('original', 'sunny');
  expect(profileScreens.career.render).toHaveBeenCalledOnce();
  profileScreens.career.el.hidden = true;
  group.careerWon('original', 'sunny');
  expect(profileScreens.career.render).toHaveBeenCalledOnce();
  inventory.el.hidden = true;
  fire('offline');
  expect(inventory.render).toHaveBeenCalledOnce();
  // #2888: the save goes out again with the connection, not only the screens.
  expect(online).not.toHaveBeenCalled();
  fire('online');
  expect(online).toHaveBeenCalledOnce();
});

/** #2520: a real account group on a device whose account root holds an account scope; `account` answers each GET /account. */
function bootScoped(account: (read: number, json: (body: unknown, status?: number, headers?: Record<string, string>) => Response, session: { accountId: string; isAdmin: boolean; csrfToken: string }) => Response | Promise<Response>, opts: { connect?(S: ReturnType<typeof createAppState>['session']): Promise<void> } = {}) {
  vi.useFakeTimers();
  vi.stubEnv('VITE_API_ORIGIN', '/api');
  vi.stubGlobal('location', new URL('https://game.test/'));
  vi.stubGlobal('history', { state: null, replaceState() {} });
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} });
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); }, removeItem: (k: string) => { stored.delete(k); } });
  const session = { accountId: 'player', isAdmin: false, csrfToken: 'csrf' };
  let reads = 0;
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  const fetch = vi.fn<typeof globalThis.fetch>(async url => {
    const path = new URL(String(url), 'https://game.test').pathname;
    if (path === '/api/account') return account(++reads, json, session);
    if (path === '/api/account/economy/p1' || path === '/api/account/economy/p2') return json({ live: true, gold: 500, xp: 0, owned: [], revision: 3 });
    if (path === '/api/account/achievements/p1') return json({ live: true, tiers: { games: 1 }, payableTiers: { games: 1 } });
    return json({ error: 'not-found' }, 404);
  });
  vi.stubGlobal('fetch', fetch);
  const S = createAppState({ createFxState, rng: seededRng(1) }).session;
  const stats = { ...newProfileStats(), games: 50 };
  S.profile = { id: 'p1', name: 'P1', inventory: [] } as unknown as Profile; S.profiles = [S.profile];
  // The device's account root holds an account scope: the save of an account that has not answered yet.
  // `signOut` keeps the scope: a sign-out the repository refused (a failed write or a pending save choice).
  const accountCloud = { view: { scope: 'account:player', conflict: null }, deviceSecret: () => 'device', hold: vi.fn(async () => {}), connect: vi.fn(async () => { await opts.connect?.(S); }), signOut: vi.fn(async () => {}) };
  const profiles = { refreshProfileButton: vi.fn(), recordVerifiedCareerWin: vi.fn(), announceBookedRarities: vi.fn() };
  const quests = { questsServerChanged: vi.fn() };
  const scopedCore = { ...core, profiles, quests, host: { ...core.host, S, accountCloud } } as unknown as AppCore;
  const renderMenu = vi.fn();
  const profileScreens = {
    career: { el: { hidden: true }, render() {} },
    profileScreen: { renderBoard() {} }, cupScreen: { el: { hidden: true }, render() {} }, feedbackScreen: { el: { hidden: true }, render() {} }, accountScreen: { el: { hidden: false }, render() {}, show() {} }, playerScreen: { el: { hidden: true }, render() {} }, ownProfileScreen: { el: { hidden: true } as HTMLElement, render() {} }, adminScreen: { render() {} },
    leaderboardScreen: { el: { hidden: true }, render() {} }, rankedChoice: { el: { hidden: true }, render() {} }, friendsScreen: { el: { hidden: true }, render() {}, open() {} }, replays: { el: { hidden: true }, render() {} },
    saveConflict: { open() {}, close() {}, render() {}, isOpen: () => false },
    inventory: { el: { hidden: true }, render() {} }, questScreen: { el: { hidden: true }, render() {} },
  };
  const group = buildAccount({ openAlerts() {}, core: scopedCore, visits: { visits: { registered() {}, matchStart() {}, matchEnd() {} } }, menuScreens: { mainMenu: { el: { hidden: true }, render: renderMenu }, modeSelect: { el: { hidden: true }, render() {} } }, profileScreens });
  const started = startAccount(group, { core: scopedCore, mainMenu: { render: renderMenu }, resumeSession() {} });
  const economyReads = (id = 'p1') => fetch.mock.calls.filter(([url]) => new URL(String(url), 'https://game.test').pathname === `/api/account/economy/${id}`).length;
  return { group, renderMenu, accountCloud, stats, started, reads: () => reads, economyReads };
}

it('#2531 AC-5: a signed-in boot reads the economy once, after the visit of the identity change', async () => {
  const b = bootScoped((_n, json, session) => json(session));
  await b.started;
  await vi.advanceTimersByTimeAsync(0);
  expect(b.group.economy!.mode('p1')).toBe('live');
  // The identity change's visit reads it (economyConsumer); the start's own refresh read the same route again.
  expect(b.economyReads()).toBe(1);
});

it('#2531: an incoming collection that changes the active profile during the cloud connect still gets its economy read', async () => {
  const b = bootScoped((_n, json, session) => json(session), {
    // The cloud reaction runs before the economy's; the collection arrives after the economy's visit started (bootstrap.ts `incoming`).
    async connect(S) { await Promise.resolve(); S.profile = { id: 'p2', name: 'P2', inventory: [] } as unknown as Profile; S.profiles = [S.profile]; },
  });
  await b.started;
  await vi.advanceTimersByTimeAsync(0);
  expect(b.economyReads('p1')).toBe(1);
  expect(b.economyReads('p2'), 'expected one read of the profile the collection made active').toBe(1);
});

it('#2520 AC-4: a boot read answered 429 is tried again after Retry-After (nothing changes while it is pending); the session, the menu and the server claim state follow without a reload', async () => {
  let answer!: (r: Response) => void;
  const b = bootScoped((n, json, session) => n === 1 ? new Promise<Response>(res => { answer = res; }) : json(session));
  await vi.advanceTimersByTimeAsync(0);
  // The first read is pending (every normal boot): no offline indicator, the economy as before this change (local).
  expect(b.group.identity.view).toMatchObject({ busy: true, session: null });
  expect(b.group.economy!.unconfirmed()).toBe(false);
  expect(b.group.economy!.mode('p1')).toBe('local');
  answer(new Response(JSON.stringify({ error: 'rate-limit' }), { status: 429, headers: { 'content-type': 'application/json', 'Retry-After': '60' } }));
  await b.started;
  // The menu badge's reading (main-menu.ts renderAchClaims): undefined tiers count locally, null waits for the server.
  const claimable = () => { const reply = b.group.achievementRewards!.tiers('p1'); return openClaimCount(b.stats, undefined, reply === undefined ? undefined : reply?.tiers ?? null); };
  // Before the retry: no session (no checkmark, no Friends tile: both read the session), and nothing claimable or payable here.
  expect(b.group.identity.view).toMatchObject({ status: 'rate-limited', session: null });
  expect(b.group.economy!.mode('p1')).toBe('offline');
  expect(b.group.economy!.unconfirmed()).toBe(true);
  expect(claimable()).toBe(0);
  expect(b.accountCloud.connect).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(59_000);
  expect(b.reads()).toBe(1);
  const rendersBefore = b.renderMenu.mock.calls.length;
  await vi.advanceTimersByTimeAsync(1_000);
  await b.group.identity.settled();
  // After it: the normal identity change ran (session, menu, cloud) and the server's economy and claim tiers are read.
  expect(b.reads()).toBe(2);
  expect(b.group.identity.view.session).toMatchObject({ accountId: 'player' });
  expect(b.renderMenu.mock.calls.length).toBeGreaterThan(rendersBefore);
  expect(b.accountCloud.connect).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'player' }));
  await vi.advanceTimersByTimeAsync(0);
  expect(b.group.economy!.mode('p1')).toBe('live');
  expect(b.group.economy!.unconfirmed()).toBe(false);
  b.group.achievementRewards!.load('p1');
  await vi.advanceTimersByTimeAsync(0);
  expect(b.group.achievementRewards!.tiers('p1')).toEqual({ live: true, tiers: { games: 1 }, payableTiers: { games: 1 }, kept: { games: 1 } });
  // The server allows tier 1 of `games`, which the profile reached: one claim, booked by the server.
  expect(claimable()).toBe(1);
});

it('#2520: a 401 whose sign-out the repository refused leaves the scope pinned, but no indicator and no offline economy', async () => {
  const b = bootScoped((_n, json) => json({ error: 'unauthorized' }, 401));
  await b.started;
  expect(b.accountCloud.signOut).toHaveBeenCalled();
  expect(b.accountCloud.view.scope).toBe('account:player');
  expect(b.group.identity.view.session).toBeNull();
  expect(b.group.economy!.unconfirmed()).toBe(false);
  expect(b.group.economy!.mode('p1')).toBe('local');
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(b.reads()).toBe(1);

});
