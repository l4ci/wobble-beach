import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createScreenRoutes } from '../../../src/app/navigation/screen-routes';
import { wardrobeStartTab } from '../../../src/ui/screens/inventory-model';
import type { SeasonId } from '../../../src/data/seasons';
import type { WardrobeOpenOptions } from '../../../src/ui/contracts/inventory';
import { createScreenLeave } from '../../../src/app/navigation/screen-leave';
import { initDestinations, stepDestination, type NavFacts } from '../../../src/app/navigation/destinations';

describe('match route prerequisites', () => {
  function setup() {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.mode = 'bot'; app.session.match.phase = 'play'; app.session.matchIdentity = 8;
    let identity: number | undefined = 8;
    const deps = { session: app.session, entryIdentity: () => identity, settings: { target: () => null } } as unknown as Parameters<typeof createScreenRoutes>[0];
    return { app, routes: createScreenRoutes(deps), oldSession: () => { identity = 7; } };
  }
  it('requires Leave/Stay for an older match entry even when its mode and hash match the current game', () => {
    const f = setup(), url = new URL('https://game.test/de/#/match/bot');
    expect(f.routes.requiresLeave(url)).toBe(false);
    f.oldSession();
    expect(f.routes.requiresLeave(url)).toBe(true);
  });
  it('keeps settings safe over a live match and permits leaving a finished result', () => {
    const f = setup();
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/settings'))).toBe(false);
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/credits'))).toBe(true);
    f.app.session.match.phase = 'over';
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/credits'))).toBe(false);
  });
  it('still asks in a new match after an earlier pause over a result (pausedFrom is never cleared)', () => {
    const f = setup();
    f.app.session.pausedFrom = 'over';
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/credits'))).toBe(true);
    f.app.session.match.phase = 'paused';
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/credits'))).toBe(false);
  });
});

describe('screen route presentation', () => {
  it('replays the short return animation on history traversal only', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.profile = {} as NonNullable<typeof app.session.profile>;
    const replayScreen = vi.fn();
    const routes = createScreenRoutes({
      session: app.session, router: { visible: () => 'm-online', standsUnder: () => false, show: vi.fn() },
      menu: { showContainer: vi.fn() }, leave: { route: () => false }, screenHandles: new Map(), homeTitle: vi.fn(), replayScreen, whenMounted: (_id: string, run: () => void) => run(),
    } as unknown as Parameters<typeof createScreenRoutes>[0]);
    routes.apply(new URL('https://game.test/de/#/play'), 'history');
    expect(replayScreen).toHaveBeenLastCalledWith('m-sub', true);
    routes.apply(new URL('https://game.test/de/#/play'), 'initial');
    expect(replayScreen).toHaveBeenLastCalledWith('m-sub', false);
  });
});

it('opens the feedback form from its address and names the screen left for it (#3096)', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.profile = {} as NonNullable<typeof app.session.profile>;
  let previous: string | null = 'm-settings';
  const openFeedback = vi.fn();
  const routes = createScreenRoutes({
    session: app.session, router: { visible: () => previous }, menu: { showContainer: vi.fn() }, leave: { route: () => false }, openFeedback,
  } as unknown as Parameters<typeof createScreenRoutes>[0]);
  routes.apply(new URL('https://game.test/en/#/feedback'), 'history');
  previous = null;
  routes.apply(new URL('https://game.test/en/#/feedback'), 'initial');
  expect(openFeedback.mock.calls).toEqual([['m-settings'], ['m-feedback']]);
});

describe('screen rendering through the registered screen handles', () => {
  function setup(ids: string[]) {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.profile = {} as NonNullable<typeof app.session.profile>;
    const handles = new Map(ids.map(id => [id, { render: vi.fn() }]));
    const homeTitle = vi.fn();
    const routes = createScreenRoutes({
      session: app.session, router: { visible: () => null, standsUnder: () => false, show: vi.fn() }, menu: { showContainer: vi.fn(), closeMenu: vi.fn() },
      leave: { route: () => false }, screenHandles: handles, homeTitle, replayScreen: vi.fn(), whenMounted: (_id: string, run: () => void) => run(),
      selectMode: vi.fn(), notice: vi.fn(),
    } as unknown as Parameters<typeof createScreenRoutes>[0]);
    const rendered = () => [...handles].filter(([, h]) => h.render.mock.calls.length > 0).map(([id]) => id);
    return { app, routes, homeTitle, rendered };
  }
  it.each([['/credits', 'm-credits'], ['/career', 'm-career'], ['/play', 'm-sub'], ['/nowhere', 'm-notfound'], ['', 'm-step1']])('renders the handle registered for %s', (path, id) => {
    const f = setup(['m-step1', 'm-sub', 'm-credits', 'm-career', 'm-notfound', 'm-profile']);
    f.routes.apply(at(path), 'initial');
    expect(f.rendered()).toEqual([id]);
    expect(f.homeTitle).toHaveBeenCalledTimes(id === 'm-step1' ? 1 : 0);
  });
  it('renders the tournament overlay by its id', () => {
    const f = setup(['tour']);
    f.app.session.mode = 'tournament'; f.app.session.match.phase = 'tourney';
    f.routes.apply(at('/tournament'), 'initial');
    expect(f.rendered()).toEqual(['tour']);
  });
  it('renders nothing for a screen without a registered handle', () => {
    const f = setup(['m-step1']);
    expect(() => f.routes.apply(at('/credits'), 'initial')).not.toThrow();
    expect(f.rendered()).toEqual([]);
  });
});

function routeFixture(profile: unknown = { id: 'p1' }, showcase: { seasons?: readonly SeasonId[]; upTo?: string } = {}) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.profile = profile as NonNullable<typeof app.session.profile>;
  let visible: string | null = 'm-step1';
  let ownFrom = 'menu';
  const router = { visible: () => visible, standsUnder: (id: string) => id === 'm-step1' && visible === 'm-sub', show: (id: string) => { visible = id; } };
  const openReplays = vi.fn((_on?: 'live' | 'replays') => { router.show('m-replays'); });
  const profileHandle = {
    from: vi.fn(() => 'step1'),
    show: vi.fn((_from: string) => { visible = 'm-profile'; }), leave: vi.fn(),
  };
  const account = { show: vi.fn(() => { visible = 'm-account'; }) }, newProfile = { open: vi.fn(() => { visible = 'm-newprofile'; }) };
  const menu = { menuOpen: () => true, openMenu: vi.fn(), showContainer: vi.fn(), closeMenu: vi.fn() };
  const quests = { leave: vi.fn() };
  const openQuests = vi.fn((_from: string, _tab?: string) => { visible = 'm-quests-screen'; });
  const focusQuests = vi.fn();
  const notice = vi.fn(), focusPauseStats = vi.fn(), openLeaderboard = vi.fn((_from: string) => { visible = 'm-leaderboard'; });
  let accountEnabled = true, rankedModes = false;
  const openInventory = vi.fn(() => { visible = 'm-inventory'; });
  const openWardrobe = vi.fn((_options?: WardrobeOpenOptions) => { visible = 'm-inventory'; });
  let playerId: string | null = null, leaderboardFrom = 'direct';
  const player = { current: () => (visible === 'm-player' ? playerId : null), open: vi.fn((id: string) => { visible = 'm-player'; playerId = id; }) };
  const ownProfile = { open: vi.fn((from: string) => { visible = 'm-me'; ownFrom = from; }), leave: vi.fn(() => { ownFrom = 'menu'; }), from: () => ownFrom };
  let signedIn = true, watching = false, cupRoom: string | null = null;
  const friends = { open: vi.fn((_tab?: string) => { visible = 'm-friends'; }) };
  const routes = createScreenRoutes({
    session: app.session, router, menu, profile: profileHandle, account, newProfile, settings: { target: () => null },
    leave: createScreenLeave({
      replay: { open: () => false, close: vi.fn() }, watch: { open: () => watching, close: vi.fn() }, quests: { hidden: () => true, leave: quests.leave }, ownProfile, profile: profileHandle,
      inventory: { close: vi.fn() }, settings: { target: () => null, close: vi.fn() },
    }),
    friends, signedIn: () => signedIn, watching: () => watching, cup: { room: () => cupRoom, list: () => { cupRoom = null; }, join: (room: string) => { cupRoom = room; } },
    openReplays, openInventory, openWardrobe, wardrobeStartTab: () => wardrobeStartTab(showcase.seasons ?? [], showcase.upTo), screenHandles: new Map(), homeTitle: vi.fn(), replayScreen: vi.fn(), whenMounted: (_id: string, run: () => void) => run(), notice, openQuests, focusQuests, focusPauseStats, pause: vi.fn(), entryIdentity: () => undefined, accountEnabled: () => accountEnabled, rankedModes: () => rankedModes, adminAllowed: () => false, openLeaderboard, player, ownProfile, leaderboardFrom: () => leaderboardFrom,
  } as unknown as Parameters<typeof createScreenRoutes>[0]);
  return { openReplays, account, newProfile, friends, signOut: () => { signedIn = false; }, watch: () => { watching = true; }, ownProfile, player, setLeaderboardFrom: (from: string) => { leaderboardFrom = from; }, app, routes, notice, openQuests, focusQuests, focusPauseStats, openLeaderboard, openInventory, openWardrobe, disableAccount: () => { accountEnabled = false; }, offerRankedModes: () => { rankedModes = true; }, profile: profileHandle, quests, menu, visibleScreen: () => visible, setVisible: (id: string) => { visible = id; } };
}
const at = (path: string) => new URL(`https://game.test/de/#${path}`);
const PUBLIC_ID = 'AbCdEfGhIjKlMnOpQrSt-_';

it('/play/ranked asks for the mode only while the server has two, else it leads to the play screen (#2926)', () => {
  const f = routeFixture();
  f.routes.apply(at('/play/ranked'), 'initial');
  expect(f.visibleScreen()).toBe('m-sub');
  f.offerRankedModes();
  f.routes.apply(at('/play/ranked'), 'initial');
  expect(f.visibleScreen()).toBe('m-ranked');
});

it.each(['initial', 'history'] as const)('cleans up the quest screen on %s route intake', source => {
  const f = routeFixture();
  f.setVisible('m-quests-screen');
  f.routes.apply(at('/play'), source);
  expect(f.quests.leave).toHaveBeenCalledOnce();
  expect(f.visibleScreen()).toBe('m-sub');
});

it('opens the tournament of a link by its token, and keeps the room in its own address (#2892)', () => {
  const f = routeFixture(), room = 'AbCdEfGhIjKlMnOpQrStUv';
  f.routes.apply(at('/t'), 'initial'); expect([f.visibleScreen(), f.routes.route()]).toEqual(['m-cup', '/t']);
  f.routes.apply(at(`/t/${room}`), 'initial'); expect([f.visibleScreen(), f.routes.route()]).toEqual(['m-cup', `/t/${room}`]);
  f.routes.apply(at('/t'), 'history'); expect([f.visibleScreen(), f.routes.route()], 'back from the room to the list').toEqual(['m-cup', '/t']);
  f.routes.apply(at('/t/no room'), 'initial'); expect(f.visibleScreen()).toBe('m-notfound');
});

it.each(['/tournament', '/match/tournament', '/match/local'])('%s without its match opens the play screen when the device refuses the mode (#3164)', path => {
  const f = routeFixture(), selectMode = vi.fn(() => false);
  const routes = createScreenRoutes({ session: f.app.session, router: { visible: () => null, show: vi.fn() }, menu: f.menu, leave: { route: () => false }, screenHandles: new Map(), homeTitle: vi.fn(), replayScreen: vi.fn(), whenMounted: vi.fn(), entryIdentity: () => undefined, selectMode, notice: f.notice } as unknown as Parameters<typeof createScreenRoutes>[0]);
  routes.apply(at(path), 'initial');
  expect(selectMode).toHaveBeenCalledOnce();
  expect(f.notice).not.toHaveBeenCalled();
});

it('opens the running matches, and the watched one only while there is one (#2895)', () => {
  const f = routeFixture();
  f.routes.apply(at('/watch'), 'initial'); expect(f.visibleScreen()).toBe('m-replays');
  f.routes.apply(at('/watch/match'), 'initial'); expect(f.visibleScreen()).toBe('m-replays');
  f.watch(); f.routes.apply(at('/watch/match'), 'history'); expect(f.visibleScreen()).toBe('m-watch-view');
});

describe('stats screen routes', () => {
  it.each(['initial', 'history'] as const)('the former address of the achievements opens Goals on their tab, and the address becomes /quests (#3085, %s)', source => {
    const f = routeFixture();
    f.routes.apply(at('/profile/achievements'), source);
    expect(f.visibleScreen()).toBe('m-quests-screen');
    expect(f.openQuests).toHaveBeenCalledExactlyOnceWith('menu', 'ach', source === 'history');
    expect(f.routes.route()).toBe('/quests');
  });
  it.each(['initial', 'history'] as const)('the former address of the statistics opens My profile, and the address becomes /me (#3076, %s)', source => {
    const f = routeFixture();
    f.routes.apply(at('/profile/stats'), source);
    expect(f.visibleScreen()).toBe('m-me');
    expect(f.ownProfile.open).toHaveBeenCalledExactlyOnceWith('menu');
    expect(f.openQuests).not.toHaveBeenCalled();
    expect(f.routes.route()).toBe('/me');
  });
  it('reports /profile/achievements as unavailable when achievements are off', () => {
    const f = routeFixture();
    f.app.session.purist = true;
    f.routes.apply(at('/profile/achievements'), 'initial');
    expect(f.openQuests).not.toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-step1');
  });
  it('shows the 404 screen for an unknown hash route instead of staying on the current screen', () => {
    const f = routeFixture();
    f.routes.apply(at('/profile'), 'initial');
    f.routes.apply(at('/foo'), 'history');
    expect(f.visibleScreen()).toBe('m-notfound');
    expect(f.routes.route()).toBe('/foo');
    f.routes.apply(at('/credits'), 'history');
    expect(f.visibleScreen()).toBe('m-credits');
  });
  it.each(['/news/nope', '/news/', '/play/nope', '/foo/bar'])('shows the 404 screen for unknown path %s', (path) => {
    const f = routeFixture();
    f.routes.apply(at(path), 'initial');
    expect(f.visibleScreen()).toBe('m-notfound');
    expect(f.notice).not.toHaveBeenCalled();
  });
  it.each(['/inventory', '/shop', '/admin'])('keeps the unavailable toast for the known but gated route %s', (path) => {
    const f = routeFixture();
    f.app.session.purist = true;
    f.routes.apply(at(path), 'initial');
    expect(f.visibleScreen()).toBe('m-step1');
    expect(f.notice).toHaveBeenCalledTimes(1);
  });
  it('opens the leaderboard on /leaderboard; without the account service it is unavailable (#1334)', () => {
    const f = routeFixture();
    f.routes.apply(at('/leaderboard'), 'initial');
    expect(f.openLeaderboard).toHaveBeenCalledTimes(1);
    expect(f.notice).not.toHaveBeenCalled();
    const g = routeFixture();
    g.disableAccount();
    g.routes.apply(at('/leaderboard'), 'initial');
    expect(g.openLeaderboard).not.toHaveBeenCalled();
    expect(g.notice).toHaveBeenCalledTimes(1);
  });
  it.each([['m-step1', 'menu'], ['m-online', 'direct'], ['m-sub', 'direct']] as const)('from %s, /leaderboard opens with the opener %s (#1388, #1426)', (previous, from) => {
    const f = routeFixture();
    f.setVisible(previous);
    f.routes.apply(at('/leaderboard'), 'history');
    expect(f.openLeaderboard).toHaveBeenCalledExactlyOnceWith(from);
  });
  it('Back from a player profile reopens the leaderboard with its own opener (#2325)', () => {
    const f = routeFixture();
    f.setVisible('m-player'); f.setLeaderboardFrom('menu');
    f.routes.apply(at('/leaderboard'), 'history');
    expect(f.openLeaderboard).toHaveBeenCalledExactlyOnceWith('menu');
  });
  it('Back from the Account panel that Change opened keeps the leaderboard\'s own opener (#2882)', () => {
    const f = routeFixture();
    f.setLeaderboardFrom('menu'); f.setVisible('m-account');
    f.routes.apply(at('/leaderboard'), 'history');
    expect(f.openLeaderboard).toHaveBeenCalledExactlyOnceWith('menu');
  });
});

describe('own profile card route (#2325 T4)', () => {
  it('opens #/me on the own card and reports it while the card is on show', () => {
    const f = routeFixture();
    f.routes.apply(at('/me'), 'initial');
    expect(f.ownProfile.open).toHaveBeenCalledOnce();
    expect(f.visibleScreen()).toBe('m-me');
    expect(f.routes.route()).toBe('/me');
  });
  it('a step back from the editor returns to the card and closes the editor', () => {
    const f = routeFixture();
    f.routes.apply(at('/me'), 'initial');
    f.routes.apply(at('/profile'), 'history');
    expect(f.profile.show).toHaveBeenLastCalledWith('card');
    f.routes.apply(at('/me'), 'history');
    expect(f.profile.leave).toHaveBeenCalledOnce();
    expect(f.ownProfile.open).toHaveBeenCalledTimes(2);
    expect(f.visibleScreen()).toBe('m-me');
  });
});

describe('My profile and the achievements opened from the pause list', () => {
  const paused = (visible: string) => {
    const f = routeFixture();
    f.app.session.mode = 'bot'; f.app.session.match.phase = 'paused';
    f.setVisible(visible);
    return f;
  };
  const PATHS = ['/me', '/profile/stats', '/profile/achievements', '/quests'];
  it.each(PATHS)('allows %s over a paused match without a leave prompt', path => {
    expect(paused('m-pause').routes.requiresLeave(at(path))).toBe(false);
  });
  it('opens My profile and the achievements tab over the pause list', () => {
    const f = paused('m-pause');
    f.routes.apply(at('/profile/stats'), 'history');
    expect(f.ownProfile.open).toHaveBeenLastCalledWith('pause');
    f.setVisible('m-pause');
    f.routes.apply(at('/profile/achievements'), 'history');
    expect(f.openQuests).toHaveBeenLastCalledWith('pause', 'ach', true);
  });
  it('focuses the pause entry when history returns from My profile to the pause route', () => {
    const f = paused('m-me');
    f.routes.apply(at('/match/bot/pause'), 'history');
    expect(f.focusPauseStats).toHaveBeenCalledOnce();
    expect(f.ownProfile.leave).toHaveBeenCalledOnce();
  });
  it.each(PATHS)('still asks before it leaves a live match for %s from elsewhere', path => {
    const f = paused('m-step1');
    f.app.session.match.phase = 'play';
    expect(f.routes.requiresLeave(at(path))).toBe(true);
  });
});

describe('account, invite and new profile routes (#2888)', () => {
  it.each(['/account', '/profile/account'])('opens %s on the Account panel and reports /profile/account', path => {
    const f = routeFixture();
    f.routes.apply(at(path), 'initial');
    expect(f.account.show).toHaveBeenCalledExactlyOnceWith();
    expect(f.visibleScreen()).toBe('m-account');
    expect(f.routes.route()).toBe('/profile/account');
  });
  it('reports the account as unavailable on a build without the account service', () => {
    const f = routeFixture();
    f.disableAccount();
    f.routes.apply(at('/profile/account'), 'initial');
    expect(f.account.show).not.toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-step1');
    expect(f.notice).toHaveBeenCalledOnce();
  });
  it('opens /profile/invite of an old link on the Invite tab and reports the address of Friends (#1703)', () => {
    const f = routeFixture();
    f.routes.apply(at('/profile/invite'), 'initial');
    expect(f.friends.open).toHaveBeenCalledExactlyOnceWith('invite');
    expect(f.visibleScreen()).toBe('m-friends');
    expect(f.routes.route()).toBe('/friends');
    expect(f.notice).not.toHaveBeenCalled();
  });
  it('opens /profile/new on the new profile panel', () => {
    const f = routeFixture();
    f.routes.apply(at('/profile/new'), 'initial');
    expect(f.newProfile.open).toHaveBeenCalledOnce();
    expect(f.routes.route()).toBe('/profile/new');
  });
  it('sends /account without a profile to onboarding first', () => {
    const f = routeFixture(null);
    f.routes.apply(at('/account'), 'initial');
    expect(f.menu.openMenu).toHaveBeenCalledWith('start');
    expect(f.account.show).not.toHaveBeenCalled();
  });
  it('restores the online status board as `address` or `history`, never as a new search (#1666)', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.profile = {} as NonNullable<typeof app.session.profile>;
    (app.session.online.conn as { phase: string }).phase = 'waiting';
    const open = vi.fn(), replayScreen = vi.fn();
    const routes = createScreenRoutes({
      session: app.session, router: { visible: () => 'm-online', standsUnder: () => false, show: vi.fn() },
      menu: { showContainer: vi.fn() }, leave: { route: () => false }, screenHandles: new Map(), homeTitle: vi.fn(), replayScreen, whenMounted: (_id: string, run: () => void) => run(), onlineStatus: { open },
    } as unknown as Parameters<typeof createScreenRoutes>[0]);
    routes.apply(new URL('https://game.test/de/#/play/online/status'), 'initial');
    expect(open).toHaveBeenLastCalledWith('address');
    routes.apply(new URL('https://game.test/de/#/play/online/status'), 'history');
    expect(open).toHaveBeenLastCalledWith('history');
    expect(open).toHaveBeenCalledTimes(2);
    expect(replayScreen).not.toHaveBeenCalled();   // the entry owns the animation
  });
});


it('canonicalizes an old shop address to the wardrobe (#2296)', () => {
  const f = routeFixture();
  f.routes.apply(at('/shop'), 'initial');
  expect(f.visibleScreen()).toBe('m-inventory');
  expect(f.routes.route()).toBe('/inventory');
});


describe('wardrobe route start tabs', () => {
  it.each([
    { seasons: ['winter'] as const, upTo: undefined, tab: 'featured' },
    { seasons: ['winter', 'halloween'] as const, upTo: '0.0.0', tab: 'seasonal:winter' },
    { seasons: [] as const, upTo: '0.0.0', tab: 'sets' },
  ])('opens the legacy shop link on $tab', ({ seasons, upTo, tab }) => {
    const f = routeFixture({ id: 'p1' }, { seasons, upTo });
    f.routes.apply(at('/shop'), 'initial');
    expect(f.openWardrobe).toHaveBeenCalledExactlyOnceWith({ tab });
    expect(f.openInventory).not.toHaveBeenCalled();
    expect(f.routes.route()).toBe('/inventory');
  });
  it('keeps the ordinary inventory route on its default Colors category', () => {
    const f = routeFixture();
    f.routes.apply(at('/inventory'), 'initial');
    expect(f.openInventory).toHaveBeenCalledExactlyOnceWith();
    expect(f.openWardrobe).not.toHaveBeenCalled();
  });
});

describe('quests history routes (#2307)', () => {
  it.each(['initial', 'history'] as const)('opens /quests on %s and reports its own address', source => {
    const f = routeFixture();
    f.routes.apply(at('/quests'), source);
    expect(f.openQuests).toHaveBeenCalledExactlyOnceWith('menu', undefined, source === 'history');
    expect(f.visibleScreen()).toBe('m-quests-screen');
    expect(f.routes.route()).toBe('/quests');
  });
  it.each([['/watch', undefined], ['/replays', undefined], ['/watch/match', 'live'], ['/replays/view', 'replays']])('%s opens the tab %s; undefined leaves the choice to Watch (#3081)', (path, tab) => {
    const f = routeFixture(); f.routes.apply(at(path), 'initial'); expect(f.openReplays.mock.calls.map(([on]) => on)).toEqual([tab]);
  });
  it.each(['/watch', '/replays', '/watch/match'])('opens Watch on %s and writes /watch; Purist hides it (#3081)', path => {
    const f = routeFixture(); f.routes.apply(at(path), 'initial');
    expect(f.visibleScreen()).toBe('m-replays'); expect(f.routes.route()).toBe('/watch'); expect(f.notice).not.toHaveBeenCalled();
    const p = routeFixture(); p.app.session.purist = true; p.routes.apply(at(path), 'initial');
    expect(p.visibleScreen()).toBe('m-step1'); expect(p.notice).toHaveBeenCalledOnce();
  });
  it('guards quests when Purist hides them', () => {
    const f = routeFixture(); f.app.session.purist = true;
    f.routes.apply(at('/quests'), 'initial');
    expect(f.openQuests).not.toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-step1');
    expect(f.notice).toHaveBeenCalledOnce();
  });
  it('opens pause participants and restores the pause opener through history', () => {
    const f = routeFixture();
    f.app.session.mode = 'bot'; f.app.session.match.phase = 'paused';
    f.setVisible('m-pause');
    expect(f.routes.requiresLeave(at('/quests'))).toBe(false);
    f.routes.apply(at('/quests'), 'history');
    expect(f.openQuests).toHaveBeenCalledExactlyOnceWith('pause', undefined, true);
    expect(f.routes.requiresLeave(at('/quests'))).toBe(false);
    expect(f.routes.requiresLeave(at('/credits'))).toBe(true);
    f.routes.apply(at('/match/bot/pause'), 'history');
    expect(f.focusQuests).toHaveBeenCalledExactlyOnceWith('pause');
    expect(f.quests.leave).toHaveBeenCalledOnce();
  });
  it('restores the home opener on browser Back', () => {
    const f = routeFixture(); f.setVisible('m-quests-screen');
    f.routes.apply(at(''), 'history');
    expect(f.visibleScreen()).toBe('m-step1');
    expect(f.focusQuests).toHaveBeenCalledExactlyOnceWith('menu');
  });
  it('requires confirmation before a running match leaves for quests', () => {
    const f = routeFixture(); f.app.session.match.phase = 'play'; f.setVisible('m-step1');
    expect(f.routes.requiresLeave(at('/quests'))).toBe(true);
  });
});

describe('public player profile route (#2325)', () => {
  it('opens m-player for /p/<publicId> and reports that address', () => {
    const f = routeFixture();
    f.routes.apply(at(`/p/${PUBLIC_ID}`), 'initial');
    expect(f.player.open).toHaveBeenCalledExactlyOnceWith(PUBLIC_ID);
    expect(f.visibleScreen()).toBe('m-player');
    expect(f.routes.route()).toBe(`/p/${PUBLIC_ID}`);
  });
  it('opens it without the account service too: the screen itself reports offline', () => {
    const f = routeFixture();
    f.disableAccount();
    f.routes.apply(at(`/p/${PUBLIC_ID}`), 'initial');
    expect(f.player.open).toHaveBeenCalledExactlyOnceWith(PUBLIC_ID);
    expect(f.notice).not.toHaveBeenCalled();
  });
  it.each(['/p/', '/p/short', `/p/${PUBLIC_ID}x`, `/p/${PUBLIC_ID.slice(1)}!`, `/p/${PUBLIC_ID}/more`, '/p'])('sends the malformed %s to the 404 screen', path => {
    const f = routeFixture();
    f.routes.apply(at(path), 'initial');
    expect(f.player.open).not.toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-notfound');
    expect(f.routes.route()).toBe(path);
  });
});

describe('2521 first-load Friends held until the account is ready', () => {
  const facts: NavFacts = {
    href: 'https://game.test/de/', hasProfile: true, accountEnabled: true, accountReady: false, sessionUnknown: false, conn: { phase: 'idle', code: '', quick: false }, runnerLive: false,
    visible: null, route: '', matchPhase: 'menu', attract: false, mode: 'bot', settingsTarget: false,
    from: { ownProfile: 'menu', profile: 'step1', leaderboard: 'direct', playtest: null }, initialReplay: false,
  };
  const NO_LINKS = { login: null, deletion: null, hint: null };
  const first = (path: string) => ({ kind: 'intake', url: at(path).href, source: 'initial', links: NO_LINKS }) as const;
  /** First-load intake while the account is unknown, then account-ready: the address the resume routes, once. */
  function resumedAddress(): URL {
    const held = stepDestination(initDestinations({ login: null, deletion: null, hint: null }), { kind: 'intake', url: at('/friends').href, source: 'initial', links: { login: null, deletion: null, hint: null } }, facts);
    expect(held.proceed).toBe(false);
    const ready = stepDestination(held.state, { kind: 'account-ready' }, { ...facts, accountReady: true });
    expect(ready.effects.map(fx => fx.do)).toEqual(['replace-address', 'resume']);
    const fx = ready.effects[0]!;
    return new URL(fx.do === 'replace-address' ? fx.url : '');
  }
  it('opens Friends after the resume when the session is signed in', () => {
    const f = routeFixture();
    f.routes.apply(resumedAddress(), 'initial');
    expect(f.friends.open).toHaveBeenCalledOnce();
    expect(f.notice).not.toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-friends');
  });
  it('opens Friends exactly once over two session answers', () => {
    const f = routeFixture();
    const held = stepDestination(initDestinations(NO_LINKS), first('/friends'), facts);
    const one = stepDestination(held.state, { kind: 'account-ready' }, { ...facts, accountReady: true });
    for (const fx of one.effects) if (fx.do === 'replace-address') f.routes.apply(new URL(fx.url), 'initial');
    const two = stepDestination(one.state, { kind: 'account-ready' }, { ...facts, accountReady: true });
    for (const fx of two.effects) if (fx.do === 'replace-address') f.routes.apply(new URL(fx.url), 'initial');
    expect(f.friends.open).toHaveBeenCalledOnce();
  });
  it('a start that threw shows a signed-out player the pitch (#2542)', () => {
    const f = routeFixture();
    f.signOut();
    const held = stepDestination(initDestinations(NO_LINKS), first('/friends'), facts);
    const r = stepDestination(held.state, { kind: 'account-ready', failed: true }, facts);
    for (const fx of r.effects) if (fx.do === 'replace-address') f.routes.apply(new URL(fx.url), 'initial');
    expect(f.friends.open).toHaveBeenCalledOnce();
    expect(f.notice).not.toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-friends');
  });
  it.each([true, false])('a failed mid-session read and an address change to Friends route at once (signed in: %s)', signedIn => {
    const f = routeFixture();
    if (!signedIn) f.signOut();
    const booted = stepDestination(initDestinations(NO_LINKS), first(''), { ...facts, accountReady: true });
    const r = stepDestination(booted.state, { kind: 'intake', url: at('/friends').href, source: 'history', links: NO_LINKS }, { ...facts, accountReady: true, sessionUnknown: true });
    expect(r.proceed).toBe(true);
    f.routes.apply(at('/friends'), 'history');
    // Signed out opens the same card with the pitch (#2542), so both outcomes open Friends and neither shows the notice.
    expect(f.friends.open).toHaveBeenCalledOnce();
    expect(f.notice).not.toHaveBeenCalled();
    // Nothing is held, so a later answer opens nothing.
    expect(stepDestination(r.state, { kind: 'account-ready' }, { ...facts, accountReady: true }).effects).toEqual([]);
  });
  it('opens the pitch after the resume when the session is a guest (#2542)', () => {
    const f = routeFixture();
    f.signOut();
    f.routes.apply(resumedAddress(), 'initial');
    expect(f.friends.open).toHaveBeenCalledOnce();
    expect(f.notice).not.toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-friends');
  });
});

describe('2326 friends list route', () => {
  it('opens m-friends for /friends when signed in and reports that address', () => {
    const f = routeFixture();
    f.routes.apply(at('/friends'), 'initial');
    expect(f.friends.open).toHaveBeenCalledOnce();
    expect(f.visibleScreen()).toBe('m-friends');
    expect(f.routes.route()).toBe('/friends');
  });
  it('2542 a signed-out player opens the pitch at /friends and the address stays', () => {
    const f = routeFixture();
    f.signOut();
    f.routes.apply(at('/friends'), 'initial');
    expect(f.friends.open).toHaveBeenCalledOnce();
    expect(f.notice).not.toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-friends');
    expect(f.routes.route()).toBe('/friends');
  });
  it('2542 a build without accounts keeps the unavailable notice and the home screen', () => {
    const f = routeFixture();
    f.signOut();
    f.disableAccount();
    f.routes.apply(at('/friends'), 'initial');
    expect(f.friends.open).not.toHaveBeenCalled();
    expect(f.notice).toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-step1');
  });
});
