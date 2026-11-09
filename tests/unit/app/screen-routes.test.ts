import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createScreenRoutes, parentRoute } from '../../../src/app/screen-routes';

describe('match route prerequisites', () => {
  function setup() {
    const app = createAppState({ rng: seededRng(1), ballStyleCount: 4 });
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
    // /credits is the old address of the Settings About tab (#613), so it is as safe as /settings.
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/credits'))).toBe(false);
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/settings/about'))).toBe(false);
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/replays'))).toBe(true);
    f.app.session.match.phase = 'over';
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/replays'))).toBe(false);
  });
});

describe('screen route presentation', () => {
  it('replays the short return animation on history traversal only', () => {
    const app = createAppState({ rng: seededRng(1), ballStyleCount: 4 });
    app.session.profile = {} as NonNullable<typeof app.session.profile>;
    const replayScreen = vi.fn();
    const routes = createScreenRoutes({
      session: app.session, router: { visible: () => 'm-online', show: vi.fn() },
      menu: { showContainer: vi.fn() }, render: vi.fn(), replayScreen,
    } as unknown as Parameters<typeof createScreenRoutes>[0]);
    routes.apply(new URL('https://game.test/de/#/play'), 'history');
    expect(replayScreen).toHaveBeenLastCalledWith('m-sub', true);
    routes.apply(new URL('https://game.test/de/#/play'), 'initial');
    expect(replayScreen).toHaveBeenLastCalledWith('m-sub', false);
  });
});

function routeFixture(profile: unknown = { id: 'p1' }) {
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 4 });
  app.session.profile = profile as NonNullable<typeof app.session.profile>;
  let visible: string | null = 'm-step1';
  let profileTab = 'settings', statsTab = 'stats', settingsTab = 'general';
  const router = { visible: () => visible, show: (id: string) => { visible = id; } };
  const profileHandle = {
    show: vi.fn((_from: string, tab = 'settings') => { visible = 'm-profile'; profileTab = tab; }),
    reopen: vi.fn((tab = 'settings') => { visible = 'm-profile'; profileTab = tab; }),
    setTab: vi.fn((tab: string) => { profileTab = tab; }), tab: () => profileTab, leave: vi.fn(),
  };
  const statsHandle = {
    show: vi.fn((_from: string, tab: string) => { visible = 'm-stats'; statsTab = tab; }),
    setTab: vi.fn((tab: string) => { statsTab = tab; }), tab: () => statsTab, leave: vi.fn(),
  };
  const settingsHandle = { target: () => null, tab: () => settingsTab, setTab: vi.fn((tab: string) => { settingsTab = tab; }) };
  const settingsUi = { showSettings: vi.fn(() => { visible = 'm-settings'; settingsTab = 'general'; }), backToSettings: vi.fn(), returnFromSettings: vi.fn() };
  const menu = { menuOpen: () => true, openMenu: vi.fn(), showContainer: vi.fn(), closeMenu: vi.fn() };
  const routes = createScreenRoutes({
    session: app.session, router, menu, profile: profileHandle, stats: statsHandle, settings: settingsHandle, settingsUi,
    render: vi.fn(), replayScreen: vi.fn(), openInventory: () => { visible = 'm-inventory'; }, notice: vi.fn(), accountEnabled: () => true,
  } as unknown as Parameters<typeof createScreenRoutes>[0]);
  return { app, routes, profile: profileHandle, stats: statsHandle, settings: settingsHandle, settingsUi, menu, visibleScreen: () => visible };
}
const at = (path: string) => new URL(`https://game.test/de/#${path}`);

describe('stats screen routes', () => {
  it.each([['/profile/stats', 'stats'], ['/profile/achievements', 'ach']])('opens %s on m-stats', (path, tab) => {
    const f = routeFixture();
    f.routes.apply(at(path), 'initial');
    expect(f.visibleScreen(), `expected visible screen 'm-stats', got '${f.visibleScreen()}'`).toBe('m-stats');
    expect(f.stats.show).toHaveBeenCalledWith('menu', tab);
  });
  it('reports the chip path while m-stats is visible', () => {
    const f = routeFixture();
    f.routes.apply(at('/profile/achievements'), 'initial');
    expect(f.routes.route()).toBe('/profile/achievements');
    f.stats.setTab('stats');
    expect(f.routes.route()).toBe('/profile/stats');
  });
  it('reports /profile/achievements as unavailable when achievements are off', () => {
    const f = routeFixture();
    f.app.session.purist = true;
    f.routes.apply(at('/profile/achievements'), 'initial');
    expect(f.stats.show).not.toHaveBeenCalled();
    expect(f.visibleScreen()).toBe('m-step1');
  });
  it('remembers the profile as opener and returns to it on /profile', () => {
    const f = routeFixture();
    f.routes.apply(at('/profile'), 'initial');
    f.routes.apply(at('/profile/stats'), 'history');
    expect(f.stats.show).toHaveBeenCalledWith('profile', 'stats');
    f.routes.apply(at('/profile'), 'history');
    expect(f.profile.reopen).toHaveBeenCalledWith('settings');
    expect(f.visibleScreen()).toBe('m-profile');
  });
});

describe('settings about routes (#613)', () => {
  it.each(['/settings/about', '/credits'])('opens %s on the Settings About tab and reports /settings/about', path => {
    const f = routeFixture();
    f.routes.apply(at(path), 'initial');
    expect(f.visibleScreen()).toBe('m-settings');
    expect(f.settings.setTab).toHaveBeenLastCalledWith('about');
    expect(f.routes.route()).toBe('/settings/about');
  });
  it('reports /settings for the General tab and follows a history step between the tabs', () => {
    const f = routeFixture();
    f.routes.apply(at('/settings'), 'initial');
    expect(f.routes.route()).toBe('/settings');
    f.routes.apply(at('/settings/about'), 'history');
    expect(f.settingsUi.showSettings).toHaveBeenCalledTimes(1);
    expect(f.routes.route()).toBe('/settings/about');
    f.routes.apply(at('/settings'), 'history');
    expect(f.settings.setTab).toHaveBeenLastCalledWith('general');
  });
  it('keeps the Settings opener for About: no fixed parent', () => {
    expect(parentRoute('/settings/about')).toBeUndefined();
    expect(parentRoute('/credits')).toBeUndefined();
  });
});

describe('wardrobe routes (#612)', () => {
  it.each(['/wardrobe', '/inventory'])('opens %s on the wardrobe and reports /wardrobe', path => {
    const f = routeFixture();
    f.routes.apply(at(path), 'initial');
    expect(f.visibleScreen()).toBe('m-inventory');
    expect(f.routes.route()).toBe('/wardrobe');
  });
});

describe('account tab routes', () => {
  it.each(['/account', '/profile/account'])('opens %s on the Konto tab of the profile', path => {
    const f = routeFixture();
    f.routes.apply(at(path), 'initial');
    expect(f.visibleScreen()).toBe('m-profile');
    expect(f.profile.tab(), `expected tab 'account', got '${f.profile.tab()}'`).toBe('account');
  });
  it('canonicalises /account to /profile/account and reports it while the Konto tab is visible', () => {
    const f = routeFixture();
    f.routes.apply(at('/account'), 'initial');
    expect(f.routes.route()).toBe('/profile/account');
    f.profile.setTab('settings');
    expect(f.routes.route()).toBe('/profile');
  });
  it('switches the tab in place when the profile is already visible', () => {
    const f = routeFixture();
    f.routes.apply(at('/profile'), 'initial');
    f.routes.apply(at('/profile/account'), 'history');
    expect(f.profile.show).toHaveBeenCalledTimes(1);
    expect(f.profile.setTab).toHaveBeenLastCalledWith('account');
  });
  it('sends /account without a profile to onboarding first', () => {
    const f = routeFixture(null);
    f.routes.apply(at('/account'), 'initial');
    expect(f.menu.openMenu).toHaveBeenCalledWith('start');
    expect(f.profile.show).not.toHaveBeenCalled();
  });
});

describe('parentRoute: structural Back target (#607)', () => {
  it.each([
    ['/play', ''], ['/play/bot', '/play'], ['/play/local', '/play'], ['/play/bots', '/play'],
    ['/play/tournament', '/play'], ['/play/online', '/play'], ['/play/online/status', '/play/online'],
    ['/wardrobe', ''], ['/inventory', ''], ['/replays', ''], ['/replays/view', '/replays'], ['/admin', ''], ['/news/abc', ''],
  ])('%s → %j', (route, parent) => expect(parentRoute(route)).toBe(parent));
  it('stats returns to its opener, home for a deep link', () => {
    expect(parentRoute('/profile/stats', 'profile')).toBe('/profile');
    expect(parentRoute('/profile/achievements', 'menu')).toBe('');
    expect(parentRoute('/profile/stats')).toBe('');
  });
  it('home, onboarding, Settings, profile and pause keep their opener (no parent)', () => {
    for (const route of ['', '/onboarding', '/settings', '/profile', '/profile/account', '/match/bot/pause']) expect(parentRoute(route)).toBeUndefined();
  });
});
