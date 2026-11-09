import type { Session } from '../game/state';
import type { GameMode } from '../config/rules';
import { isPaused } from '../game/online-match';
import { t } from '../i18n';
import { visibleFeatures } from '../profile/features';
import type { ScreenRouter } from '../ui/router';
import type { ProfileHandle } from '../ui/screens/profile';
import type { StatsHandle } from '../ui/screens/stats';
import type { SettingsHandle } from '../ui/screens/settings';
import type { NavigationSource } from './url-navigation';
import type { Menu } from './menu';
import { screenMeta, type ScreenId } from '../config/screens';
import { NEWS, newsIdFromPath } from '../data/news';

const modeName = (mode: GameMode): string => mode === '2p' ? 'local' : mode;
const routeMode = (name: string): GameMode | null => name === 'local' ? '2p' : ['bot', 'bots', 'online', 'tournament'].includes(name) ? name as GameMode : null;
/** Fixed parents of the structural routes (design note #453 §1). Home is ''. */
const PARENTS: Readonly<Record<string, string>> = {
  '/play': '', '/play/tournament': '/play', '/play/online': '/play', '/play/online/status': '/play/online',
  '/wardrobe': '', '/inventory': '', '/replays': '', '/replays/view': '/replays', '/admin': '',
};

/**
 * Parent route of a route, the target of screen Back and Esc through `navigation.back(fallback, parent)`.
 * `undefined`: the route keeps its opener (Settings, profile, pause, match setup), so Back follows the entry before it.
 * Stats returns to its opener, which only the stats screen knows (`statsFrom`).
 */
export function parentRoute(route: string, statsFrom?: 'profile' | 'menu'): string | undefined {
  if (route in PARENTS) return PARENTS[route];
  if (route === '/profile/stats' || route === '/profile/achievements') return statsFrom === 'profile' ? '/profile' : '';
  if (route.startsWith('/news/')) return '';
  if (/^\/play\/(bot|local|bots)$/.test(route)) return '/play';
  return undefined;
}

interface RouteDeps {
  session: Session;
  router: ScreenRouter;
  menu: Pick<Menu, 'menuOpen' | 'openMenu' | 'showContainer' | 'closeMenu'>;
  profile: ProfileHandle;
  stats: StatsHandle;
  settings: Pick<SettingsHandle, 'target' | 'tab' | 'setTab'>;
  settingsUi: { showSettings(): void; backToSettings(): void; returnFromSettings(target: NonNullable<ReturnType<SettingsHandle['target']>>): void };
  selectMode(mode: GameMode): boolean;
  render(id: ScreenId): void;
  replayScreen(id: ScreenId, returning: boolean): void;
  openInventory(): void;
  openReplays(): void;
  openAdmin(): void;
  accountEnabled(): boolean;
  adminAllowed(): boolean;
  closeReplay(): void;
  closeSettings(): void;
  clearInventory(): void;
  notice(text: string): void;
  pause(): void;
  entryIdentity(): unknown;
  /** News overlay: the entry shown now (null when closed) and the opener. */
  news: { current(): string | null; open(id: string): void };
}

/** Screen guards and presentation only. Neither traversal nor reload can start a game or a connection. */
export function createScreenRoutes(d: RouteDeps) {
  const s = d.session;
  const matchRoute = () => `/match/${modeName(s.mode)}`;
  const paused = () => s.mode === 'online' ? isPaused(s.online) : s.match.phase === 'paused';
  const hasMatch = () => !['menu', 'tourney'].includes(s.match.phase);
  /** Paths of the profile and stats overlays; `/account` is the e-mail and bookmark alias of the Konto tab. */
  const playerPath = (path: string) => path.startsWith('/profile') || path === '/account';
  /** `/credits` is the old address of the About tab; `route()` writes `/settings/about`. */
  const settingsPath = (path: string) => path === '/settings' || path === '/settings/about' || path === '/credits';
  /** The editors of the Settings transaction over a paused match: Settings and the profile with its Konto tab. */
  const editorPath = (path: string) => settingsPath(path) || path === '/account' || path === '/profile' || path === '/profile/account';
  /** `/inventory` is the old address of the wardrobe; `route()` writes `/wardrobe`. */
  const wardrobePath = (path: string) => path === '/wardrobe' || path === '/inventory';
  function route(): string {
    if (d.menu.menuOpen()) {
      const id = d.router.visible();
      if (id === 'm-step2') return `/play/${modeName(s.mode)}`;
      if (id === 'm-profile') return d.profile.tab() === 'account' ? '/profile/account' : '/profile';
      if (id === 'm-stats') return d.stats.tab() === 'ach' ? '/profile/achievements' : '/profile/stats';
      if (id === 'm-pause') return `${matchRoute()}/pause`;
      if (id === 'm-news') { const news = d.news.current(); return news ? `/news/${news}` : ''; }
      if (id === 'm-settings') return d.settings.tab() === 'about' ? '/settings/about' : '/settings';
      const path = id ? screenMeta(id).path : undefined;
      if (path !== undefined) return path;
    }
    if (hasMatch()) return `${matchRoute()}${paused() ? '/pause' : ''}`;
    return s.match.phase === 'tourney' ? '/tournament' : !s.profile ? '/onboarding' : '';
  }
  let returning = false;
  function show(id: ScreenId): void { d.menu.showContainer(); d.router.show(id); d.render(id); d.replayScreen(id, returning); }
  function unavailable(): void { d.notice(t('screens.navigation.unavailable')); show('m-step1'); }
  function apply(url: URL, source: NavigationSource): void {
    returning = source === 'history';
    const path = url.hash === '#/' ? '' : url.hash.replace(/^#/, '');
    const previous = d.router.visible();
    if (previous === 'm-replay-viewer' && path !== '/replays/view') d.closeReplay();
    if (previous === 'm-stats' && !playerPath(path)) d.stats.leave();
    if ((previous === 'm-profile' || previous === 'm-stats') && !playerPath(path)) d.profile.leave();
    if (previous === 'm-inventory' && !wardrobePath(path)) d.clearInventory();
    if ((previous === 'm-settings' || previous === 'm-profile') && !editorPath(path)) {
      const target = d.settings.target();
      if (target) {
        d.closeSettings();
        // Pause, result and tournament return through their established transaction.
        if (route() === path || (hasMatch() && path === matchRoute())) return;
      }
    }
    if (!s.profile) { d.menu.openMenu('start'); return; }
    if (!path) { show('m-step1'); return; }
    if (path === '/onboarding') { show('m-step1'); return; }
    if (settingsPath(path)) {
      // An open Settings origin means the editor chain is still alive (e.g. left through a replay link): show the editor again, do not seed a second chain.
      if (previous !== 'm-settings' && d.settings.target()) d.settingsUi.backToSettings();
      else if (previous !== 'm-settings') {
        if (!(previous && (['m-step1', 'm-sub', 'm-step2', 'm-tour', 'm-online', 'm-online-status', 'm-pause', 'tour'] as ScreenId[]).includes(previous)) && !hasMatch()) show('m-step1');
        d.settingsUi.showSettings();
      }
      // Both tabs share one screen: the path picks the tab, and a tab switch from history follows it.
      if (d.router.visible() === 'm-settings') d.settings.setTab(path === '/settings' ? 'general' : 'about');
      return;
    }
    if (path === '/play') { show('m-sub'); return; }
    if (path === '/play/online/status') {
      if (s.online.conn.phase !== 'idle') show('m-online-status');
      else { show('m-online'); d.notice(t('screens.navigation.sessionExpired')); }
      return;
    }
    if (path.startsWith('/play/')) {
      const mode = routeMode(path.slice(6));
      if (!mode) unavailable();
      else if (!d.selectMode(mode)) show('m-sub');
      return;
    }
    if (path === '/profile' || path === '/profile/account' || path === '/account') {
      // The address of `/account` becomes `/profile/account` through route() when navigation writes the entry.
      const tab = path === '/profile' ? 'settings' : 'account';
      if (tab === 'account' && !d.accountEnabled()) { unavailable(); return; }
      d.menu.showContainer();
      if (previous === 'm-profile') d.profile.setTab(tab);
      // Back from the stats screen returns to the profile that opened it, with its opener and edits.
      else if (previous === 'm-stats') d.profile.reopen(tab);
      else d.profile.show('step1', tab);
      return;
    }
    if (path === '/profile/stats' || path === '/profile/achievements') {
      if (path.endsWith('/achievements') && !visibleFeatures(s).achievements) { unavailable(); return; }
      const tab = path.endsWith('/stats') ? 'stats' : 'ach';
      d.menu.showContainer();
      if (previous === 'm-stats') d.stats.setTab(tab);
      else d.stats.show(previous === 'm-profile' ? 'profile' : 'menu', tab);
      return;
    }
    if (wardrobePath(path) && visibleFeatures(s).inventory) { d.menu.showContainer(); d.openInventory(); return; }
    if (path === '/replays' || path === '/replays/view') {
      if (!visibleFeatures(s).replays) { unavailable(); return; }
      if (path === '/replays/view' && s.replayPlayer) { show('m-replay-viewer'); return; }
      d.menu.showContainer(); d.openReplays();
      if (path.endsWith('/view')) d.notice(t('screens.navigation.sessionExpired'));
      return;
    }
    if (path.startsWith('/news/')) {
      // Home stays the origin of the overlay; an unknown or malformed id opens nothing.
      const news = newsIdFromPath(path);
      if (news && NEWS.some(e => e.id === news)) { show('m-step1'); d.news.open(news); }
      else unavailable();
      return;
    }
    if (path === '/admin' && d.adminAllowed()) { d.menu.showContainer(); d.openAdmin(); return; }
    if (path === '/tournament') {
      if (s.mode === 'tournament' && s.match.phase === 'tourney') { d.menu.closeMenu(); d.router.show('tour'); d.render('tour'); }
      else { d.selectMode('tournament'); d.notice(t('screens.navigation.sessionExpired')); }
      return;
    }
    const match = /^\/match\/(bot|bots|local|tournament|online)(\/pause)?$/.exec(path);
    if (match) {
      const mode = routeMode(match[1])!;
      const owned = d.entryIdentity();
      if (hasMatch() && s.mode === mode && (owned === undefined || owned === s.matchIdentity)) {
        if (match[2] || paused()) { d.pause(); d.menu.openMenu('pause'); }
        else d.menu.closeMenu();
      } else { d.selectMode(mode); d.notice(t('screens.navigation.sessionExpired')); }
      return;
    }
    unavailable();
  }
  function requiresLeave(url: URL): boolean {
    const live = hasMatch() && (s.mode === 'online' ? s.online.phase !== 'ended' : s.match.phase !== 'over' && s.pausedFrom !== 'over');
    if (!live) return false;
    const path = url.hash.replace(/^#/, '');
    // Settings is a presentation transaction over a paused match; no destructive departure.
    if (settingsPath(path) || (editorPath(path) && d.settings.target())) return false;
    const identity = d.entryIdentity();
    const current = identity === undefined || identity === null || identity === s.matchIdentity;
    return !current || (path !== matchRoute() && path !== `${matchRoute()}/pause`);
  }
  /** Parent of the visible screen. Match setup over a live match keeps its own Back (pause or Leave/Stay). */
  function parent(): string | undefined {
    const here = route();
    return here.startsWith('/play/') && hasMatch() ? undefined : parentRoute(here, d.stats.from());
  }
  return { route, parent, apply, requiresLeave };
}
