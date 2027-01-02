import { createMenuBrand } from '../../ui/components/menu-brand';
import { mountMatchStatus } from '../../ui/components/match-status';
import { mountMatchViewers } from '../../ui/components/match-viewers';
import { mountLinkStatus } from '../../ui/components/link-status';
import type { PerfLinePorts } from '../../ui/screens/perf-overlay';
import { linkView } from '../online-link';
import { mountAppControls } from '../../ui/components/app-controls';
import { matchStatusView } from '../match-status';
import { mountMainMenu } from '../../ui/screens/main-menu';
import { mountModeSelect } from '../../ui/screens/mode-select';
import { mountOnlineLobby } from '../../ui/screens/online-lobby';
import { mountOnlineStatus } from '../../ui/screens/online-status';
import type { mountOnlineEnd } from '../../ui/screens/online-end';
import { mountOnlineQuickBar } from '../../ui/screens/online-quick-bar';
import { effectiveCourtZoom, fitView } from '../../render/view';
import { createHudPresentation, type HudPresentation } from '../hud-presentation';
import * as G from '../../game/session';
import { ruleFlags } from '../../config/rules';
import { mountOnlinePause } from '../../ui/screens/online-pause';
import type { mountMatchSetup } from '../../ui/screens/match-setup';
import type { mountTournamentSetup } from '../../ui/screens/tournament-setup';
import { mountGameOver } from '../../ui/screens/game-over';
import { mountPause } from '../../ui/screens/pause';
import { mountOnboarding } from '../../ui/screens/onboarding';
import type { mountAccount } from '../../ui/screens/account';
import { mountProfile } from '../../ui/screens/profile';
import type { mountQuests } from '../../ui/screens/quests';
import type { mountCredits } from '../../ui/screens/credits';
import type { mountFeedback } from '../../ui/screens/feedback';
import type { mountCareer } from '../../ui/screens/career';
import { mountNotFound } from '../../ui/screens/not-found';
import type { NewsHandle, NewsTexts } from '../../ui/screens/news';
import type { mountInventory } from '../../ui/screens/inventory';
import type { mountAdmin } from '../../ui/screens/admin';
import type { mountLeaderboard } from '../../ui/screens/leaderboard';
import type { mountPlayer } from '../../ui/screens/player';
import type { mountFriends } from '../../ui/screens/friends';
import type { mountNewProfile } from '../../ui/screens/new-profile';
import type { mountOwnProfile } from '../../ui/screens/own-profile';
import type { mountReplays } from '../../ui/screens/replays';
import type { mountReplayViewer } from '../../ui/screens/replay-viewer';
import type { mountWatchView } from '../../ui/screens/watch-view';
import type { mountCup } from '../../ui/screens/cup';
import type { mountBonusRun } from '../../ui/screens/bonus-run';
import type { mountPlaytest } from '../../ui/screens/playtest';
import { sideDevices, teamDevice } from '../../config/team';
import { ownTeamSide, teamMatch } from '../../game/team-match';
import type { mountTeamSetup } from '../../ui/screens/team-setup';
import type { mountRankedChoice } from '../../ui/screens/ranked-choice';
import { mountZoomBar } from '../../ui/screens/zoom-bar';
import { tournamentPlayers } from '../../ui/screens/tournament-setup-model';
import type { mountTournamentOverlay } from '../../ui/screens/tournament-overlay';
import { mountTouchSticks } from '../../ui/screens/touch-sticks';
import { mountControlHint } from '../../ui/screens/control-hint';
import { mountRotateHint } from '../../ui/components/rotate-hint';
import { controlHintDue } from '../../profile/stats';
import { mountTiltHud } from '../../ui/screens/tilt-hud';
import type { mountSettings } from '../../ui/screens/settings';
import { NEWS, type NewsEntry, type NewsText } from '../../data/news';
import { bindReplayOpener } from '../replay-playback';
import { loadAdminTexts, loadLateTexts, loadPlaytestTexts, loadTeamTexts, t } from '../../i18n';
import { $ } from '../../ui/dom';
import { toast, watchToastContext } from '../../ui/components/toast';
import { installScrollFade } from '../../ui/components/scroll-fade';
import { mountSaveConflict } from '../../ui/components/save-conflict';
import { menuEl } from '../../ui/device';
import { attachCardDialog } from '../card-dialog';
import { attachCardSnap } from '../card-snap';
import type { TouchEditorHandle } from '../../ui/screens/touch-editor';
import { createLazyScreens, type LazyScreen, type LazyScreens } from '../lazy-screen';
import { loadLateStyles } from '../late-styles';
import { loadFailed } from '../load-failed';
import { gameView } from '../game-view-load';
import type { LazyPart } from '../../ui/screens/types';
import { ACCOUNT_DEF, ADMIN_DEF, BONUS_RUN_DEF, CAREER_DEF, CREDITS_DEF, CUP_DEF, FEEDBACK_DEF, FRIENDS_DEF, INVENTORY_DEF, LEADERBOARD_DEF, MATCH_SETUP_DEF, NEWS_DEF, NEW_PROFILE_DEF, ONLINE_END_DEF, OWN_PROFILE_DEF, PLAYER_DEF, PLAYTEST_DEF, QUESTS_DEF, RANKED_DEF, REPLAYS_DEF, REPLAY_VIEWER_DEF, SETTINGS_DEF, TEAM_DEF, TOURNAMENT_OVERLAY_DEF, TOUCH_EDITOR_DEF, TOURNAMENT_SETUP_DEF, WATCH_VIEW_DEF } from '../../ui/screens/defs';
import { applyI18n } from '../../ui/i18n-dom';
import { followOutfitState, type UiContextGroup } from './ui-context';
import type { MatchGroup } from './match';
import type { RoutingGroup } from './routing';
import type { SaveConflictHandle } from '../../ui/components/save-conflict';
import type { AccountGroup } from './account';
import type { MenuGroup } from './menu';
import type { NavigationGroup } from '../navigation/wire';
import type { InputGroup } from './input';
import type { ReplayDoc } from '../../storage/replay-codec';
import { loadOldVisitors } from '../../render/old-visitors';
import { loadAllSkinParts } from '../../render/skins/registry';
import type { AppCore } from '../core';

export interface MenuScreens {
  matchStatus: ReturnType<typeof mountMatchStatus>;
  mainMenu: ReturnType<typeof mountMainMenu>;
  modeSelect: ReturnType<typeof mountModeSelect>;
  matchSetup: ReturnType<typeof mountMatchSetup>;
  onlineLobby: ReturnType<typeof mountOnlineLobby>;
  onlineStatus: ReturnType<typeof mountOnlineStatus>;
  tournamentSetup: ReturnType<typeof mountTournamentSetup>;
  pauseMenu: ReturnType<typeof mountPause>;
}

/** The news overlay as the wiring holds it: `open` reports nothing back, so a call before the module arrived waits for it. */
type LazyNews = Omit<NewsHandle, 'open'> & { open(id?: string): void };
/**
 * Post texts (#2089): one file per post and language, fetched when its post is shown and kept, with the usual retry notice.
 * A debug build lists every file up front so its preload fetches them before the harness looks; posts a spec adds
 * (`addNews`) bring their texts along.
 */
function newsTexts(lazy: LazyScreens, added: ReadonlyMap<string, NewsText>): NewsTexts {
  const parts = new Map<string, LazyPart<NewsText>>();
  const part = (id: string, lang: string): LazyPart<NewsText> => {
    const key = `${id}.${lang}`;
    let found = parts.get(key);
    if (!found) parts.set(key, found = lazy.part(() => import('../../data/news-text').then(m => m.loadNewsText(id, lang))));
    return found;
  };
  if (__WB_DEBUG_HOOK__) for (const entry of NEWS) for (const lang of entry.langs) part(entry.id, lang);
  return (id, lang, then) => {
    const own = added.get(`${id}.${lang}`);
    if (own) then(own); else part(id, lang).use(then);
  };
}

interface MenuScreensInputs {
  core: AppCore;
  context: Pick<UiContextGroup, 'uiCtx'>;
  match: Pick<MatchGroup, 'debug'>;
  routing: Pick<RoutingGroup, 'menuBrandSlot'>;
  lazy: LazyScreens;
}

export interface ProfileScreens {
  onboarding: ReturnType<typeof mountOnboarding>;
  profileScreen: ReturnType<typeof mountProfile>;
  accountScreen: ReturnType<typeof mountAccount>;
  newProfileScreen: ReturnType<typeof mountNewProfile>;
  saveConflict: SaveConflictHandle;
  questScreen: ReturnType<typeof mountQuests>;
  credits: ReturnType<typeof mountCredits>;
  feedbackScreen: ReturnType<typeof mountFeedback>;
  career: ReturnType<typeof mountCareer>;
  notFound: ReturnType<typeof mountNotFound>;
  news: LazyNews;
  inventory: ReturnType<typeof mountInventory>;
  replays: ReturnType<typeof mountReplays>;
  replayViewer: ReturnType<typeof mountReplayViewer>;
  /** Running matches of others (#2895) and the one on show. */
  watchView: ReturnType<typeof mountWatchView>;
  /** What plays the match on it. */
  watchedMatch: LazyPart<typeof import('../watched-match')>;
  /** The tournament between devices (#2892). */
  cupScreen: ReturnType<typeof mountCup>;
  rankedChoice: ReturnType<typeof mountRankedChoice>;
  playtestScreen: ReturnType<typeof mountPlaytest>;
  teamScreen: ReturnType<typeof mountTeamSetup>;
  bonusRunScreen: ReturnType<typeof mountBonusRun>;
  zoomBar: ReturnType<typeof mountZoomBar>;
  touchEditor: TouchEditorHandle;
  settingsScreen: ReturnType<typeof mountSettings>;
  adminScreen: ReturnType<typeof mountAdmin>;
  leaderboardScreen: ReturnType<typeof mountLeaderboard>;
  playerScreen: ReturnType<typeof mountPlayer>;
  friendsScreen: ReturnType<typeof mountFriends>;
  ownProfileScreen: ReturnType<typeof mountOwnProfile>;
  /** For a shared link. The replay list opens its replays through `replayService`. */
  openSharedReplay(doc: ReplayDoc, back?: () => void): void;
  /** The screens fetched when first opened (#1878): `when` defers a route's show until its screen is mounted. */
  lazy: Pick<LazyScreens, 'when' | 'ready' | 'warm' | 'preload'>;
}

interface ProfileScreensInputs {
  core: AppCore;
  context: Pick<UiContextGroup, 'uiCtx' | 'replayState'>;
  router: RoutingGroup['router'];
  lazy: LazyScreens;
  account: Pick<AccountGroup, 'saveConflictGate' | 'identity' | 'board'>;
  menuScreens: Pick<MenuScreens, 'mainMenu' | 'modeSelect' | 'pauseMenu' | 'onlineLobby'>;
  menu: Pick<MenuGroup, 'menu'>;
  navigation: Pick<NavigationGroup, 'closePlayer'>;
  match: Pick<MatchGroup, 'navigation' | 'debug'>;
}

export interface MatchScreens {
  tournamentOverlay: ReturnType<typeof mountTournamentOverlay>;
  controlHint: ReturnType<typeof mountControlHint>;
  /** Portrait phone match: suggests turning the phone (#2164). */
  rotateHint: ReturnType<typeof mountRotateHint>;
  tiltHud: ReturnType<typeof mountTiltHud>;
  gameOver: ReturnType<typeof mountGameOver>;
  onlineEnd: LazyScreen<ReturnType<typeof mountOnlineEnd>>;
  quickBar: ReturnType<typeof mountOnlineQuickBar>;
  linkStatus: ReturnType<typeof mountLinkStatus>;
  /** What the line of the performance overlay needs from the match screen. */
  perfLine: Omit<PerfLinePorts, 'corner'>;
  /** The eye with the number of spectators, for the two players (#2895). */
  matchViewers: ReturnType<typeof mountMatchViewers>;
  onlinePause: ReturnType<typeof mountOnlinePause>;
  appControls: ReturnType<typeof mountAppControls>;
  /** Cached HUD size and safe area, shared by the frame and the online overlays (#1873). */
  hud: HudPresentation;
  showControlHint(humans: boolean): void;
}

interface MatchScreensInputs {
  core: AppCore;
  lazy: LazyScreens;
  context: Pick<UiContextGroup, 'uiCtx'>;
  input: Pick<InputGroup, 'inputApi'>;
}

/** The loader of the late screens, shared by the menu and the profile area. */
export function buildLazyScreens(h: { routing: Pick<RoutingGroup, 'router'> }): LazyScreens {
  // A screen mounted after boot gets its fixed texts in the language of the moment, as `buildMenu` does for the others.
  return createLazyScreens({ visible: () => h.routing.router.visible(), failed: loadFailed, texts: async () => { await Promise.all([loadLateTexts(), loadLateStyles()]); }, mounted: screen => { applyI18n(screen.el, true); } });
}

/** Menu area: the match-flow cards inside `#menu`, mounted in the DOM order of the old index.html. */
export function mountMenuScreens(h: MenuScreensInputs): MenuScreens {
  const { app, canvas } = h.core.host;
  const matchStatus = mountMatchStatus(canvas(), () => matchStatusView(app));
  // Mount the touch sticks before attachInput (the input gets #stick/#stick2 by id)
  mountTouchSticks();
  const mainMenu = mountMainMenu(menuEl, h.context.uiCtx);
  h.routing.menuBrandSlot.bind(createMenuBrand($('m-brand'), menuEl));
  const modeSelect = mountModeSelect(menuEl, h.context.uiCtx);
  const matchSetup = h.lazy.screen(MATCH_SETUP_DEF, () => import('../../ui/screens/match-setup').then(m => () => m.mountMatchSetup($('cardwrap'), h.context.uiCtx)), { prepare: () => {}, startNow: () => false }).handle;   // a card (#1441)
  const onlineLobby = mountOnlineLobby($('cardwrap'), h.context.uiCtx);
  const onlineStatus = mountOnlineStatus($('cardwrap'), h.context.uiCtx);   // a board card (#1623)
  const { profilePlayer, syncProfiles } = tournamentPlayers(h.context.uiCtx);   // the start syncs the players before the card is there
  const tournamentSetup = h.lazy.screen(TOURNAMENT_SETUP_DEF, () => import('../../ui/screens/tournament-setup').then(m => () => m.mountTournamentSetup($('cardwrap'), h.context.uiCtx)), { profilePlayer, syncProfiles }).handle;
  const pauseMenu = mountPause(menuEl, h.context.uiCtx);
  return { matchStatus, mainMenu, modeSelect, matchSetup, onlineLobby, onlineStatus, tournamentSetup, pauseMenu };
}

/** Profile area: the card screens in `#cardwrap` (profile, stats, inventory, replays, settings, admin, news, credits, feedback). */
export function mountProfileScreens(h: ProfileScreensInputs): ProfileScreens {
  const { onAccountCloudChange, accountCloud, replayService } = h.core.host;
  // Card screens in #cardwrap (stays in index.html with .ptitle), then the body siblings after #menu: #stick, #stick2, #tour, #version, #toast, #ctrlhint, #help
  const cardwrap = $('cardwrap');
  const { uiCtx } = h.context;
  const onboarding = mountOnboarding(cardwrap, uiCtx);
  const profileScreen = mountProfile(cardwrap, uiCtx, () => h.navigation.closePlayer());
  const saveConflict = mountSaveConflict(document.body, uiCtx, { onLater: conflict => h.account.saveConflictGate.later(conflict), guestImportNote: () => accountCloud?.guestImportNote() === true });
  const { lazy } = h;
  // Fetched before the start menu when the address asks for it: a sign-in link of a mail opens it before anything else (#2888).
  const accountScreen = lazy.screen(ACCOUNT_DEF, () => import('../../ui/screens/account').then(m => () => m.mountAccount(cardwrap, uiCtx, () => h.navigation.closePlayer())), {}).handle;
  // The own profile card (#2325 T4): fetched on first open like the player profile, it draws the wobble the same way.
  // Its X and the one of the achievements land here only without a history entry to step back to.
  const backFromOwnProfile = (from: 'menu' | 'pause'): void => { uiCtx.home.back(from); if (from === 'pause') $('p-stats').focus(); };
  const ownProfileScreen = lazy.screen(OWN_PROFILE_DEF, () => import('../../ui/screens/own-profile').then(m => () => m.mountOwnProfile(cardwrap, uiCtx, backFromOwnProfile)), { from: () => 'menu', leave: () => {} }).handle;
  const newProfileScreen = lazy.screen(NEW_PROFILE_DEF, () => import('../../ui/screens/new-profile').then(m => () => m.mountNewProfile(cardwrap, uiCtx)), {}).handle;
  const questScreen = lazy.screen(QUESTS_DEF, () => import('../../ui/screens/quests').then(m => () => m.mountQuests(cardwrap, uiCtx, from => uiCtx.home.back(from))), { close: () => {}, leave: () => {} }).handle;
  const credits = lazy.screen(CREDITS_DEF, () => import('../../ui/screens/credits').then(m => () => m.mountCredits(cardwrap, uiCtx)), {}).handle;
  const feedbackScreen = lazy.screen(FEEDBACK_DEF, () => import('../feedback').then(m => () => m.feedbackForm(cardwrap, uiCtx, h)), {}).handle;
  const career = lazy.screen(CAREER_DEF, () => import('../../ui/screens/career').then(m => () => m.mountCareer(cardwrap, uiCtx)), {}).handle;
  const notFound = mountNotFound(cardwrap, uiCtx);
  const addedNews = new Map<string, NewsText>();
  const texts = newsTexts(lazy, addedNews);
  h.match.debug.attach({ addNews: entry => {
    for (const lang of ['de', 'en'] as const) addedNews.set(`${entry.id}.${lang}`, entry[lang]);
    (NEWS as NewsEntry[]).push({ id: entry.id, date: entry.date, langs: ['de', 'en'] });
    uiCtx.screens.mainMenu.render();
  } });
  const news = lazy.screen<LazyNews>(NEWS_DEF, () => import('../../ui/screens/news').then(m => () => m.mountNews(cardwrap, uiCtx, texts)), { current: () => null }).handle;
  // A step between posts replaces the card's history entry (#2541): one push per step overran the browser's session
  // history cap (50 in Chromium), so Close walked back to an entry that was gone. Browser Back closes the card.
  news.onChange = () => h.match.navigation.changed(true);
  // Wardrobe and replay viewer draw any part (thumbnails, swatches, previews, stored looks): their module counts as
  // arrived once every part is loaded too (#2091), so the old screen stays on show until both are there.
  const withParts = <T>(module: Promise<T>): Promise<T> => Promise.all([module, loadAllSkinParts()]).then(([m]) => m);
  const inventory = lazy.screen(INVENTORY_DEF, () => withParts(import('../../ui/screens/inventory')).then(m => () => m.mountInventory(cardwrap, uiCtx)), { previewBall: null, previewColor: null }).handle;
  // The list plays each replay through to check it, so a match of two against two (#3000) needs its code first. Without it that card is grey.
  const teamReplays = (): Promise<void> | undefined => replayService.list().some(doc => doc.rules.team) ? uiCtx.team?.load().catch(() => undefined) : undefined;
  const replays = lazy.screen(REPLAYS_DEF, () => Promise.all([import('../../ui/screens/replays'), teamReplays()]).then(([m]) => () => m.mountReplays(cardwrap, uiCtx)), { forget: () => {} });   // every other screen calls `forget` when it shows, the home at the start too: that must not load this one
  // A replay draws the HUD, so the viewer waits for the game-view chunk too (#2088), and one without an arena shows the old beach (#3046).
  const replayViewer = lazy.screen(REPLAY_VIEWER_DEF, () => withParts(Promise.all([import('../../ui/screens/replay-viewer'), gameView.load(), loadOldVisitors()])).then(([m]) => () => m.mountReplayViewer(menuEl, uiCtx)), {});
  // The viewer is fetched with its first replay (#1878); until it is there the list stays on show. Once mounted it opens
  // in the same turn, so a navigation transaction that opens it (a shared link) still sees it on show.
  const openSharedReplay = bindReplayOpener({
    service: replayService, whenMounted: run => { lazy.when(REPLAY_VIEWER_DEF.id, run); }, session: h.core.host.S, state: h.context.replayState,
    yieldFrame: () => new Promise(resolve => requestAnimationFrame(() => resolve())),
    show: () => { h.router.show('m-replay-viewer'); }, render: () => { replayViewer.handle.render(); }, started: () => { h.core.profiles.secret('replays'); },
    failed: (shared, back) => {
      if (back) back(); else if (shared) uiCtx.home.to('m-step1'); else replays.handle.open();
      toast(t(shared && !back ? 'screens.replays.gone' : 'screens.replayViewer.failed'));
    },
  });
  lazy.part(loadOldVisitors);   // the stand-in for late arena art gets its visitors with the idle downloads
  // Like the replay viewer: the HUD and every part a player can wear come first.
  const watchView = lazy.screen(WATCH_VIEW_DEF, () => withParts(Promise.all([import('../../ui/screens/watch-view'), gameView.load()])).then(([m]) => () => m.mountWatchView(menuEl, uiCtx)), { tick: () => {} }).handle;
  const watchedMatch = lazy.part(() => import('../watched-match'));
  // Its players wear any part, like the podium's.
  const cupScreen = lazy.screen(CUP_DEF, () => withParts(import('../../ui/screens/cup')).then(m => () => m.mountCup(cardwrap, uiCtx)), {}).handle;
  const playtestScreen = lazy.screen(PLAYTEST_DEF, () => Promise.all([import('../../ui/screens/playtest'), uiCtx.playtest?.load(), loadPlaytestTexts()]).then(([m]) => () => m.mountPlaytest(cardwrap, uiCtx)), { fresh: () => Promise.resolve() }, { onOpen: true }).handle;
  const teamScreen = lazy.screen(TEAM_DEF, () => Promise.all([import('../../ui/screens/team-setup'), uiCtx.team?.load(), loadTeamTexts()]).then(([m]) => () => m.mountTeamSetup(cardwrap, uiCtx)), {}, { onOpen: true }).handle;
  const bonusRunScreen: LazyScreen<ReturnType<typeof mountBonusRun>> = lazy.screen(BONUS_RUN_DEF, () => Promise.all([import('../../ui/screens/bonus-run'), uiCtx.bonusRun?.load()]).then(([m]) => () => m.mountBonusRun(cardwrap, uiCtx)), {
    interrupted() {},
    // A stored match goes on without waiting for this screen: the strip comes when the code does, if a match of the run is still on.
    started() { void bonusRunScreen.load().then(screen => { if (uiCtx.bonusRun?.playing()) screen.started(); }, () => undefined); },
  }, { onOpen: true });
  const rankedChoice = lazy.screen(RANKED_DEF, () => import('../../ui/screens/ranked-choice').then(m => () => m.mountRankedChoice(cardwrap, uiCtx)), {}).handle;
  const zoomBar = mountZoomBar(menuEl, uiCtx);
  const touchEditor = lazy.screen(TOUCH_EDITOR_DEF, () => import('../touch-editor').then(m => () => m.touchEditorScreen(menuEl, h.core.host.S)), {}).handle;
  const bindings = lazy.part(() => import('../../ui/screens/settings-bindings'));
  const alerts = lazy.part(() => import('../../ui/screens/settings-alerts'));
  const settingsScreen = lazy.screen(SETTINGS_DEF, () => import('../../ui/screens/settings').then(m => () => m.mountSettings(cardwrap, uiCtx, zoomBar, bindings, alerts, touchEditor)), { target: () => null, retarget: () => {}, clear: () => {} }).handle;
  const adminScreen = lazy.screen(ADMIN_DEF, () => Promise.all([import('../../ui/screens/admin'), loadAdminTexts()]).then(([m]) => () => m.mountAdmin(cardwrap, uiCtx, () => uiCtx.home.to('m-step1'))), {}, { onOpen: true }).handle;   // admins only: never fetched ahead (#2163)
  // Back without a history entry to step onto: the origin's home screen.
  const leaderboardScreen = lazy.screen(LEADERBOARD_DEF, () => import('../../ui/screens/leaderboard').then(m => () => m.mountLeaderboard(cardwrap, uiCtx, from => uiCtx.home.back(from))), { from: () => 'direct' }).handle;
  // Public player profile (#2325): opened from a leaderboard name or a `#/p/<id>` link; without an entry to step back onto, home.
  const playerScreen = lazy.screen(PLAYER_DEF, () => import('../../ui/screens/player').then(m => () => m.mountPlayer(cardwrap, uiCtx)), { current: () => null }).handle;
  // The friends list (#2326): signed-in players only; the X returns home.
  const friendsScreen = lazy.screen(FRIENDS_DEF, () => import('../../ui/screens/friends').then(m => () => m.mountFriends(cardwrap, uiCtx)), {}).handle;
  const followOwnSets = followOutfitState(() => uiCtx.outfits?.state() ?? 'off', inventory);
  onAccountCloudChange(() => {
    if (!accountScreen.el.hidden) accountScreen.render();
    followOwnSets();
    uiCtx.screens.mainMenu.render();   // the mark on the profile button follows the save (#2888)
    h.account.saveConflictGate.check();
    if (accountCloud?.view.status === 'signed-out' && h.account.identity.view.session) void h.account.identity.refresh();
  });
  attachCardDialog(menuEl, cardwrap, [$('wrap'), $('help'), $('version')]);
  attachCardSnap(menuEl, cardwrap);
  return { touchEditor, onboarding, profileScreen, accountScreen, newProfileScreen, saveConflict, questScreen, credits, feedbackScreen, career, notFound, news, inventory, replays: replays.handle, replayViewer: replayViewer.handle, watchView, watchedMatch, cupScreen, rankedChoice, playtestScreen, teamScreen, bonusRunScreen: bonusRunScreen.handle, zoomBar, settingsScreen, adminScreen, leaderboardScreen, playerScreen, friendsScreen, ownProfileScreen, openSharedReplay, lazy };
}

/** Match area: tournament overlay, control hint, rotate hint, game-over and the online overlays. */
export function mountMatchScreens(h: MatchScreensInputs): MatchScreens {
  const { S, devs, twoHumans } = h.core.host;
  const { uiCtx } = h.context;
  // Fetched with the tournament setup, the only way to a run (`whenTournament`).
  const tournamentOverlay = h.lazy.screen(TOURNAMENT_OVERLAY_DEF, () => import('../../ui/screens/tournament-overlay').then(m => () => { const overlay = m.mountTournamentOverlay(uiCtx); installScrollFade(overlay.el); watchToastContext(overlay.el); return overlay; }), { host: { hidden: true } }).handle;
  const controlHint = mountControlHint();
  /** Finished games of each profile on a seat; guest and bot seats have no profile and pass nothing (#1358). */
  const seatGames = (): number[] => [0, 1].flatMap(i => { const p = h.core.profiles.profileAt(i); return p ? [S.stats[p.id]?.games ?? 0] : []; });
  /** Sets the touch layout from the current settings and flashes the hint while a seated profile is below the game limit; shared by the session and online start paths. */
  /**
   * A new player's first match (#2160), against a bot on side 1: its hint stays until the player's first ball touch, or
   * until the match ends or the menu returns. The hint flashes inside the start, before the start is recorded, so the
   * first match still reads `due` here.
   */
  const firstMatchRelease = (): (() => boolean) | undefined => {
    if (S.firstMatch !== 'due' || S.mode !== 'bot') return undefined;
    return () => S.match.stats.touches[ownTeamSide(S) ?? 0] > 0 || S.match.phase === 'over' || S.match.phase === 'menu';
  };
  const showControlHint: MatchScreens['showControlHint'] = humans => {
    const hint = controlHint, seats = teamMatch(S)?.seats, people = seats?.flatMap(c => c ? [teamDevice(c)] : []);
    const two = people ? people.length > 1 : twoHumans(), own = people?.[0] ?? devs[0];
    hint.setSelectedDevice(!two && own !== 'auto' ? own : null, S.bindings);
    // Two people at one device: each court half shows the controls of its own device (#2645).
    hint.setSides(!two ? null : seats ? [sideDevices(seats, 0), sideDevices(seats, 1)] : [devs[0], devs[1]], S.bindings);
    hint.setCourtZoom(effectiveCourtZoom(S.viewZoom ?? 1, fitView.s));
    hint.setTouchJump(S.touchJump); hint.setTouchLayout(S.touchFixed && !two); hint.flash(humans && controlHintDue(seatGames()), firstMatchRelease());
  };
  const tiltHud = mountTiltHud(() => { void h.input.inputApi.tilt.request(); });
  const gameOver = mountGameOver(uiCtx);
  // Comes with the code of an online match (`matchCode`), so no match starts without it.
  const onlineEnd = h.lazy.screen(ONLINE_END_DEF, () => import('../../ui/screens/online-end').then(m => () => { const end = m.mountOnlineEnd(uiCtx); watchToastContext(end.el); return end; }), { render: () => {} });
  // The search indicator keeps clear of the score of the match on screen: the box the HUD draws at camera zoom 1 (#1719).
  const { app } = h.core.host;
  const hud = createHudPresentation();
  const scoreArgs = () => {
    const phase = app.session.match.phase;
    const flags = ruleFlags(G.ruleInputs(app.session));
    const code = gameView.current();   // the HUD's code: there once a match or replay started (#2088)
    return phase === 'menu' || phase === 'tourney' || !code ? null : { code, args: [fitView, hud.size(), G.effSets(app), appControls.bounds(), !!flags.timeLimit || flags.catchUp || flags.speedUp, hud.line()] as const };
  };
  const scoreBox = () => { const s = scoreArgs(); return s && s.code.scoreBlockBox(...s.args); };
  const quickBar = mountOnlineQuickBar({ ...uiCtx, scoreBox });
  const onlinePause = mountOnlinePause(uiCtx);
  const appControls = mountAppControls(document.body, uiCtx);
  const linkStatus = mountLinkStatus(document.body, () => linkView(app), scoreBox);
  const matchViewers = mountMatchViewers(document.body, { controls: appControls.bounds, score: () => { const s = scoreArgs(); return s && s.code.scoreBlockRows(...s.args); }, line: hud.line });
  const rotateHint = mountRotateHint(document.body);
  const perfLine: MatchScreens['perfLine'] = { limit: () => matchViewers.left() ?? appControls.bounds()?.x, moved: hud.setLine };
  return { tournamentOverlay, controlHint, rotateHint, tiltHud, gameOver, onlineEnd, quickBar, linkStatus, perfLine, matchViewers, onlinePause, appControls, hud, showControlHint };
}
