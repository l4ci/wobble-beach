import type { Session } from '../../game/state';
import type { GameMode } from '../../config/rules';
import { onlineView } from '../../game/online-match';
import { matchLiveness } from '../../game/match-liveness';
import { t } from '../../i18n';
import { visibleFeatures } from '../../profile/features';
import type { ScreenRouter } from '../../ui/router';
import type { ProfileHandle } from '../../ui/screens/profile';
import { enterScreen, type EnterableScreen } from '../../ui/screens/types';
import type { LeaderboardFrom } from '../../ui/context';
import type { QuestsFrom } from '../../ui/screens/quests';
import type { GoalsTab } from '../../ui/components/goal-claims';
import type { OwnProfileHandle } from '../../ui/screens/own-profile';
import type { SettingsHandle } from '../../ui/screens/settings';
import type { OnlineStatusHandle } from '../../ui/screens/online-status';
import type { NavigationSource } from './url-navigation';
import { editorPath, ownProfilePath, type ScreenLeave } from './screen-leave';
import type { Menu } from '../menu';
import type { WardrobeOpenOptions } from '../../ui/contracts/inventory';
import type { WatchTab } from '../../ui/contracts/live-watch';
import type { ShopTabId } from '../../profile/shop';
import { FORMER_ACHIEVEMENTS_PATH, FORMER_INVITE_PATH, screenMeta, screenPath, type DynamicScreenRoute, type ScreenId } from '../../config/screens';
import { NEWS, newsIdFromPath } from '../../data/news';
import { isPublicId, isTourRoom } from '@wobble/shared/protocol';

/** Goals, or the former address of the achievements, which are a tab of it (#3085). */
const goalsPath = (path: string): boolean => path === screenPath('m-quests-screen') || path === FORMER_ACHIEVEMENTS_PATH;
const modeName = (mode: GameMode): string => mode === '2p' ? 'local' : mode;
const routeMode = (name: string): GameMode | null => name === 'local' ? '2p' : ['bot', 'bots', 'online', 'tournament'].includes(name) ? name as GameMode : null;
interface RouteDeps {
  session: Session;
  router: ScreenRouter;
  menu: Pick<Menu, 'menuOpen' | 'openMenu' | 'showContainer' | 'closeMenu'>;
  profile: Pick<ProfileHandle, 'show'>;
  newProfile: { open(): void };
  /** The Account window (#2888). */
  account: { show(): void };
  /** The screen-leave table (#2105), shared with the direct show path. */
  leave: Pick<ScreenLeave, 'route'>;
  settings: Pick<SettingsHandle, 'target'>;
  settingsUi: { showSettings(): void; backToSettings(): void; returnFromSettings(target: NonNullable<ReturnType<SettingsHandle['target']>>): void };
  selectMode(mode: GameMode): boolean;
  /** A started bot match waits on this device (#2407): a reload of its address lands on the home screen, where its notice is. */
  openMatchHeld(): boolean;
  /** Every registered screen by id (#1952); a route renders the screen it shows through it. */
  screenHandles: Pick<ReadonlyMap<ScreenId, EnterableScreen>, 'get'>;
  /** Refreshes the home title once the home screen has rendered. */
  homeTitle(): void;
  replayScreen(id: ScreenId, returning: boolean): void;
  /** Runs `run` once the screen is mounted: at once, or when a screen fetched on first open has arrived (#1878). */
  whenMounted(id: ScreenId, run: () => void): void;
  onlineStatus: Pick<OnlineStatusHandle, 'open'>;
  /** Opens a room of two against two (#3000); test builds only, no menu leads there yet. */
  openQuests(from: QuestsFrom, tab?: GoalsTab, returning?: boolean): void;
  /** Restore the quest entry after history leaves the card; leave() clears its saved opener. */
  focusQuests(from: QuestsFrom): void;
  openInventory(): void;
  openWardrobe(options: WardrobeOpenOptions): void;
  wardrobeStartTab(): ShopTabId;
  openReplays(on?: WatchTab): void;
  /** A match of others is on show (#2895). */
  watching(): boolean;
  /** The tournament between devices (#2892): the room on show, the list of rooms, and the way into another room. */
  cup: { room(): string | null; list(): void; join(room: string): void };
  openAdmin(): void;
  /** Feedback and bug reports (#3096); `from` is the screen left for it. */
  openFeedback(from: ScreenId): void;
  openLeaderboard(from: LeaderboardFrom): void;
  /** Opener of the leaderboard card: Back from a player profile reopens the leaderboard with it. */
  leaderboardFrom(): LeaderboardFrom;
  /** Public player profile (#2325): the public id on show (null when closed) and the opener. */
  player: { current(): string | null; open(publicId: string): void };
  /** My profile with the statistics (#2325 T4, #3076). */
  ownProfile: Pick<OwnProfileHandle, 'open' | 'from'>;
  /** The friends list (#2326); a signed-out player gets the pitch (#2542). `invite` opens it on the Invite tab. */
  friends: { open(tab?: 'invite'): void };
  signedIn(): boolean;
  accountEnabled(): boolean;
  /** The server has Ranked Classic and Turbo (#2926). */
  rankedModes(): boolean;
  adminAllowed(): boolean;
  notice(text: string): void;
  pause(): void;
  /** Focus the pause entry that opened My profile once the pause list is back. */
  focusPauseStats(): void;
  entryIdentity(): unknown;
  /** News overlay: the entry shown now (null when closed) and the opener. */
  news: { current(): string | null; open(id: string): void };
}

/** Screen guards and presentation only. Neither traversal nor reload can start a game or a connection. */
export function createScreenRoutes(d: RouteDeps) {
  const s = d.session;
  const matchRoute = () => `/match/${modeName(s.mode)}`;
  const paused = () => matchLiveness(s).paused;
  const hasMatch = () => matchLiveness(s).present;
  const dynamicRoutes: Record<DynamicScreenRoute, () => string> = {
    mode: () => `/play/${modeName(s.mode)}`,
    pause: () => `${matchRoute()}/pause`,
    missing: () => missing,
    news: () => { const news = d.news.current(); return news ? `/news/${news}` : ''; },
    cup: () => { const room = d.cup.room(); return room ? `/t/${room}` : '/t'; },
    player: () => { const player = d.player.current(); return player ? `/p/${player}` : ''; },
  };
  function route(): string {
    if (d.menu.menuOpen()) {
      const id = d.router.visible();
      const meta = id ? screenMeta(id) : undefined;
      if (meta?.route) return dynamicRoutes[meta.route]();
      if (meta?.path !== undefined) return meta.path;
    }
    if (hasMatch()) return `${matchRoute()}${paused() ? '/pause' : ''}`;
    return s.match.phase === 'tourney' ? screenPath('tour') : !s.profile ? screenPath('m-onboard') : '';
  }
  function render(id: ScreenId): void {
    const screen = d.screenHandles.get(id);
    if (screen) enterScreen(screen);
    if (id === 'm-step1') d.homeTitle();
  }
  /** Whether `screen` is the pause list or My profile opened from it. */
  const overPause = (screen: ScreenId | null): boolean => screen === 'm-pause' || (screen === 'm-me' && d.ownProfile.from() === 'pause');
  let returning = false;
  /** Address of the unknown route on the 404 screen; route() reports it so the address bar keeps it and a reload shows 404 again. */
  let missing = '';
  function show(id: ScreenId): void {
    const back = returning;
    d.whenMounted(id, () => { const stood = d.router.standsUnder(id); d.menu.showContainer(); d.router.show(id); render(id); if (!stood) d.replayScreen(id, back); });
  }
  function unavailable(): void { d.notice(t('screens.navigation.unavailable')); show('m-step1'); }
  /** Truly unknown paths only; known-but-gated routes keep `unavailable()`. */
  function notFound(path: string): void { missing = path; show('m-notfound'); }
  function apply(url: URL, source: NavigationSource): void {
    returning = source === 'history';
    const path = url.hash === '#/' ? '' : url.hash.replace(/^#/, '');
    const previous = d.router.visible(), opener = overPause(previous) ? 'pause' : 'menu';   // before the leave table resets it
    // Pause, result and tournament return through their established transaction when Settings closes over them.
    if (d.leave.route(previous, path) && (route() === path || (hasMatch() && path === matchRoute()))) return;
    if (!s.profile) { d.menu.openMenu('start'); return; }
    if (!path) { show('m-step1'); if (previous === 'm-quests-screen') d.focusQuests('menu'); return; }
    if (path === screenPath('m-onboard')) { show('m-step1'); return; }
    if (path === screenPath('m-settings')) {
      // Controls editor and zoom bar lie over the Settings without an address of their own: Back onto theirs closes them (#3326).
      if (previous === 'm-touch' || previous === 'm-zoom') { d.screenHandles.get(previous)?.close?.(); return; }
      if ((previous === 'm-profile' || previous === 'm-account') && d.settings.target()) d.settingsUi.backToSettings();
      else if (previous !== 'm-settings') {
        if (!(previous && (['m-step1', 'm-sub', 'm-step2', 'm-tour', 'm-online', 'm-online-status', 'm-pause', 'tour'] as ScreenId[]).includes(previous)) && !hasMatch()) show('m-step1');
        d.settingsUi.showSettings();
      }
      return;
    }
    if (path === screenPath('m-sub')) { show('m-sub'); return; }
    if (path === screenPath('m-online-status')) {
      if (onlineView(s).conn.phase !== 'idle') { d.menu.showContainer(); d.onlineStatus.open(returning ? 'history' : 'address'); }
      else { show('m-online'); d.notice(t('screens.navigation.sessionExpired')); }
      return;
    }
    // Classic or Turbo (#2926): a server without both modes has nothing to choose, so its address leads to the play screen.
    if (path === screenPath('m-ranked')) { show(d.rankedModes() ? 'm-ranked' : 'm-sub'); return; }
    if (path === screenPath('m-playtest')) { show('m-playtest'); return; }
    if (path === screenPath('m-team')) { show('m-team'); return; }
    if (path === screenPath('m-bonus-run')) { show('m-bonus-run'); return; }
    if (path.startsWith('/play/')) {
      const mode = routeMode(path.slice(6));
      if (!mode) notFound(path);
      else if (!d.selectMode(mode)) show('m-sub');
      return;
    }
    if (path === screenPath('m-profile')) { d.menu.showContainer(); if (previous !== 'm-profile') d.profile.show(previous === 'm-me' ? 'card' : 'step1'); return; }
    if (path === screenPath('m-newprofile')) { d.menu.showContainer(); d.newProfile.open(); return; }
    // The address of `/account` becomes `/profile/account` through route() when navigation writes the entry.
    if (path === screenPath('m-account') || path === '/account') {
      if (d.accountEnabled()) { d.menu.showContainer(); d.account.show(); } else unavailable();
      return;
    }
    if (ownProfilePath(path)) { d.menu.showContainer(); d.ownProfile.open(opener); return; }
    // The former address of the achievements becomes `/quests` through route().
    if (goalsPath(path)) {
      if (!visibleFeatures(s).quests) { unavailable(); return; }
      const from = hasMatch() && paused() ? 'pause' : 'menu', back = returning;
      d.whenMounted('m-quests-screen', () => {
        d.menu.showContainer(); d.openQuests(from, path === FORMER_ACHIEVEMENTS_PATH ? 'ach' : undefined, back); d.replayScreen('m-quests-screen', back);
      });
      return;
    }
    // Old shop addresses canonicalize to /inventory through route(), like /account above.
    if (path === screenPath('m-inventory') || path === '/shop') {
      if (visibleFeatures(s).inventory) {
        d.menu.showContainer();
        if (path === '/shop') d.openWardrobe({ tab: d.wardrobeStartTab() });
        else d.openInventory();
      } else unavailable();
      return;
    }
    if (path === screenPath('m-replay-viewer')) {
      if (!visibleFeatures(s).replays) { unavailable(); return; }
      if (s.replayPlayer && !s.replayPlayer.live) { show('m-replay-viewer'); return; }
      d.menu.showContainer(); d.openReplays('replays'); d.notice(t('screens.navigation.sessionExpired'));
      return;
    }
    // Watch (#3081). The former address of the replays becomes `/watch` through route(). A reload of a live match has no match any more: the list is where the next one is.
    if (path === screenPath('m-watch-view') && d.watching()) { show('m-watch-view'); return; }
    if (path === screenPath('m-replays') || path === '/replays' || path === screenPath('m-watch-view')) {
      if (visibleFeatures(s).replays) { d.menu.showContainer(); d.openReplays(path === screenPath('m-watch-view') ? 'live' : undefined); } else unavailable();
      return;
    }
    if (path === '/t') { d.cup.list(); show('m-cup'); return; }
    if (path.startsWith('/t/')) {
      // The link of a tournament room (#2892). A place this tab holds already is not asked for again.
      const room = path.slice(3);
      if (isTourRoom(room)) { d.cup.join(room); show('m-cup'); } else notFound(path);
      return;
    }
    if (path === screenPath('m-credits')) { show('m-credits'); return; }
    if (path === screenPath('m-feedback')) { d.menu.showContainer(); d.openFeedback(previous ?? 'm-feedback'); return; }
    // Purist hides the career (#1725): its address leads to the play screen, where its entry would be.
    if (path === screenPath('m-career')) { show(visibleFeatures(s).career ? 'm-career' : 'm-sub'); return; }
    if (path.startsWith('/news/')) {
      // Home stays the origin of the overlay; an unknown or malformed id opens nothing.
      const news = newsIdFromPath(path);
      if (news && NEWS.some(e => e.id === news)) { show('m-step1'); d.news.open(news); }
      else notFound(path);
      return;
    }
    if (path.startsWith('/p/')) {
      // Public player profile (#2325), signed in or not; a malformed id is an unknown address.
      const id = path.slice(3);
      if (isPublicId(id)) { d.menu.showContainer(); d.player.open(id); }
      else notFound(path);
      return;
    }
    if (path === screenPath('m-leaderboard')) {
      // Back from a player profile, or from the Account window that Change opened, keeps the leaderboard's own opener, so its Back still returns there.
      const from = previous === 'm-player' || previous === 'm-account' ? d.leaderboardFrom() : previous === 'm-step1' ? 'menu' : 'direct';
      if (d.accountEnabled()) { d.menu.showContainer(); d.openLeaderboard(from); } else unavailable();
      return;
    }
    if (path === screenPath('m-friends') || path === FORMER_INVITE_PATH) {
      // A first load waits for the session (#2521). A signed-out player gets the pitch (#2542); a build without accounts keeps the notice.
      if (d.signedIn() || d.accountEnabled()) { d.menu.showContainer(); d.friends.open(path === FORMER_INVITE_PATH ? 'invite' : undefined); } else unavailable();
      return;
    }
    if (path === screenPath('m-admin')) {
      if (d.adminAllowed()) { d.menu.showContainer(); d.openAdmin(); } else unavailable();
      return;
    }
    if (path === screenPath('tour')) {
      if (s.mode === 'tournament' && s.match.phase === 'tourney') { d.menu.closeMenu(); d.router.show('tour'); render('tour'); }
      else if (!d.selectMode('tournament')) show('m-sub');   // refused: its reason is shown (#3164)
      else d.notice(t('screens.navigation.sessionExpired'));
      return;
    }
    const match = /^\/match\/(bot|bots|local|tournament|online)(\/pause)?$/.exec(path);
    if (match) {
      const mode = routeMode(match[1])!;
      const owned = d.entryIdentity();
      if (hasMatch() && s.mode === mode && (owned === undefined || owned === s.matchIdentity)) {
        if (match[2] || paused()) { d.pause(); d.menu.openMenu('pause'); if (previous === 'm-me') d.focusPauseStats(); if (previous === 'm-quests-screen') d.focusQuests('pause'); }
        else d.menu.closeMenu();
      } else if (mode === 'bot' && d.openMatchHeld()) show('m-step1');
      else if (!d.selectMode(mode)) show('m-sub');
      else d.notice(t('screens.navigation.sessionExpired'));
      return;
    }
    // Unknown address: the 404 screen with its way home instead of silently staying on the current screen.
    notFound(path);
  }
  function requiresLeave(url: URL): boolean {
    const m = matchLiveness(s);
    if (!m.present || !m.live) return false;
    const path = url.hash.replace(/^#/, '');
    // Settings is a presentation transaction over a paused match; no destructive departure.
    if (path === screenPath('m-settings') || (editorPath(path) && d.settings.target())) return false;
    // My profile over the paused match is the same kind of detour.
    if (ownProfilePath(path) && overPause(d.router.visible())) return false;
    // Goals is a detour over the pause list; other departures still use Leave/Stay.
    if (goalsPath(path) && paused() && (d.router.visible() === 'm-pause' || d.router.visible() === 'm-quests-screen')) return false;
    const identity = d.entryIdentity();
    const current = identity === undefined || identity === null || identity === s.matchIdentity;
    return !current || (path !== matchRoute() && path !== `${matchRoute()}/pause`);
  }
  return { route, apply, requiresLeave };
}
