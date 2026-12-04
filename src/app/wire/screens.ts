import { createMenuBrand } from '../../ui/components/menu-brand';
import { mountMatchStatus } from '../../ui/components/match-status';
import { mountLinkStatus } from '../../ui/components/link-status';
import { linkView } from '../online-link';
import { mountAppControls } from '../../ui/components/app-controls';
import { matchStatusView } from '../match-status';
import { mountMainMenu } from '../../ui/screens/main-menu';
import { mountModeSelect } from '../../ui/screens/mode-select';
import { mountOnlineLobby } from '../../ui/screens/online-lobby';
import { mountOnlineStatus } from '../../ui/screens/online-status';
import { mountOnlineEnd } from '../../ui/screens/online-end';
import { mountOnlineQuickBar } from '../../ui/screens/online-quick-bar';
import { scoreBlockBox } from '../../render/hud';
import { fitView } from '../../render/view';
import { createHudPresentation, type HudPresentation } from '../hud-presentation';
import * as G from '../../game/session';
import { catchUpOn, speedUpOn, timeLimitTicks } from '../../config/rules';
import { mountOnlinePause } from '../../ui/screens/online-pause';
import { mountMatchSetup } from '../../ui/screens/match-setup';
import { mountTournamentSetup } from '../../ui/screens/tournament-setup';
import { mountGameOver } from '../../ui/screens/game-over';
import { mountPause } from '../../ui/screens/pause';
import { mountOnboarding } from '../../ui/screens/onboarding';
import { mountProfile } from '../../ui/screens/profile';
import { mountQuests } from '../../ui/screens/quests';
import { mountStats } from '../../ui/screens/stats';
import { mountCredits } from '../../ui/screens/credits';
import { mountCareer } from '../../ui/screens/career';
import { mountNotFound } from '../../ui/screens/not-found';
import { mountNews } from '../../ui/screens/news';
import { mountInventory } from '../../ui/screens/inventory';
import { mountShop } from '../../ui/screens/shop';
import { mountAdmin } from '../../ui/screens/admin';
import { mountLeaderboard } from '../../ui/screens/leaderboard';
import { mountReplays } from '../../ui/screens/replays';
import { mountReplayViewer } from '../../ui/screens/replay-viewer';
import { mountZoomBar } from '../../ui/screens/zoom-bar';
import { mountTournamentOverlay } from '../../ui/screens/tournament-overlay';
import { mountTouchSticks } from '../../ui/screens/touch-sticks';
import { mountControlHint } from '../../ui/screens/control-hint';
import { controlHintDue } from '../../profile/stats';
import { mountTiltHud } from '../../ui/screens/tilt-hud';
import { mountSettings } from '../../ui/screens/settings';
import { NEWS, type NewsEntry } from '../../data/news';
import { ReplayPlayer } from '../../game/replay-player';
import { t } from '../../i18n';
import { $ } from '../../ui/dom';
import { toast } from '../../ui/components/toast';
import { mountSaveConflict } from '../../ui/components/save-conflict';
import { menuEl } from '../../ui/device';
import { attachCardDialog } from '../card-dialog';
import { attachCardSnap } from '../card-snap';
import type { UiContextGroup } from './ui-context';
import type { MatchGroup } from './match';
import type { RoutingGroup } from './routing';
import type { SaveConflictHandle } from '../../ui/components/save-conflict';
import type { AccountGroup } from './account';
import type { MenuGroup } from './menu';
import type { NavigationGroup } from '../navigation/wire';
import type { InputGroup } from './input';
import type { ReplayDoc } from '../../storage/replay-codec';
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

interface MenuScreensInputs {
  core: AppCore;
  context: Pick<UiContextGroup, 'uiCtx'>;
  match: Pick<MatchGroup, 'debug'>;
  routing: Pick<RoutingGroup, 'menuBrandSlot'>;
}

export interface ProfileScreens {
  onboarding: ReturnType<typeof mountOnboarding>;
  profileScreen: ReturnType<typeof mountProfile>;
  saveConflict: SaveConflictHandle;
  statsScreen: ReturnType<typeof mountStats>;
  questScreen: ReturnType<typeof mountQuests>;
  credits: ReturnType<typeof mountCredits>;
  career: ReturnType<typeof mountCareer>;
  notFound: ReturnType<typeof mountNotFound>;
  news: ReturnType<typeof mountNews>;
  inventory: ReturnType<typeof mountInventory>;
  replays: ReturnType<typeof mountReplays>;
  replayViewer: ReturnType<typeof mountReplayViewer>;
  zoomBar: ReturnType<typeof mountZoomBar>;
  settingsScreen: ReturnType<typeof mountSettings>;
  adminScreen: ReturnType<typeof mountAdmin>;
  leaderboardScreen: ReturnType<typeof mountLeaderboard>;
  shop: ReturnType<typeof mountShop>;
  openReplay(doc: ReplayDoc): Promise<void>;
}

interface ProfileScreensInputs {
  core: AppCore;
  context: Pick<UiContextGroup, 'uiCtx' | 'replayState'>;
  routing: Pick<RoutingGroup, 'router'>;
  account: Pick<AccountGroup, 'saveConflictGate' | 'identity'>;
  menuScreens: Pick<MenuScreens, 'mainMenu' | 'modeSelect' | 'pauseMenu' | 'onlineLobby'>;
  menu: Pick<MenuGroup, 'menu'>;
  navigation: Pick<NavigationGroup, 'closePlayer'>;
  match: Pick<MatchGroup, 'navigation'>;
}

export interface MatchScreens {
  tournamentOverlay: ReturnType<typeof mountTournamentOverlay>;
  controlHint: ReturnType<typeof mountControlHint>;
  tiltHud: ReturnType<typeof mountTiltHud>;
  gameOver: ReturnType<typeof mountGameOver>;
  onlineEnd: ReturnType<typeof mountOnlineEnd>;
  quickBar: ReturnType<typeof mountOnlineQuickBar>;
  linkStatus: ReturnType<typeof mountLinkStatus>;
  onlinePause: ReturnType<typeof mountOnlinePause>;
  appControls: ReturnType<typeof mountAppControls>;
  /** Cached HUD size and safe area, shared by the frame and the online overlays (#1873). */
  hud: HudPresentation;
  showControlHint(humans: boolean): void;
}

interface MatchScreensInputs {
  core: AppCore;
  context: Pick<UiContextGroup, 'uiCtx'>;
  input: Pick<InputGroup, 'inputApi'>;
}

/** Menu area: the match-flow cards inside `#menu`, mounted in the DOM order of the old index.html. */
export function mountMenuScreens(h: MenuScreensInputs): MenuScreens {
  const { app, canvas } = h.core.host;
  const matchStatus = mountMatchStatus(canvas(), () => matchStatusView(app));
  // Touch-Sticks vor attachInput einhängen (der Input holt #stick/#stick2 per id)
  mountTouchSticks();
  const mainMenu = mountMainMenu(menuEl, h.context.uiCtx);
  h.match.debug.attach({ addNews: entry => { (NEWS as NewsEntry[]).push(entry); mainMenu.render(); } });
  h.routing.menuBrandSlot.bind(createMenuBrand($('m-brand'), menuEl));
  const modeSelect = mountModeSelect(menuEl, h.context.uiCtx);
  const matchSetup = mountMatchSetup($('cardwrap'), h.context.uiCtx);   // a card (#1441)
  const onlineLobby = mountOnlineLobby($('cardwrap'), h.context.uiCtx);
  const onlineStatus = mountOnlineStatus($('cardwrap'), h.context.uiCtx);   // a board card (#1623)
  const tournamentSetup = mountTournamentSetup($('cardwrap'), h.context.uiCtx);
  const pauseMenu = mountPause(menuEl, h.context.uiCtx);
  return { matchStatus, mainMenu, modeSelect, matchSetup, onlineLobby, onlineStatus, tournamentSetup, pauseMenu };
}

/** Profile area: the card screens in `#cardwrap` (profile, stats, shop, inventory, replays, settings, admin, news, credits). */
export function mountProfileScreens(h: ProfileScreensInputs): ProfileScreens {
  const { onAccountCloudChange, accountCloud, replayService } = h.core.host;
  // Karten-Screens in #cardwrap (bleibt samt .ptitle in index.html), dann die Body-Geschwister nach #menu: #stick, #stick2, #tour, #version, #toast, #ctrlhint, #help
  const cardwrap = $('cardwrap');
  const { uiCtx } = h.context;
  const onboarding = mountOnboarding(cardwrap, uiCtx);
  const profileScreen = mountProfile(cardwrap, uiCtx, () => h.navigation.closePlayer());
  const saveConflict = mountSaveConflict(document.body, uiCtx, { onLater: conflict => h.account.saveConflictGate.later(conflict), guestImportNote: () => accountCloud?.guestImportNote() === true });
  const statsScreen = mountStats(cardwrap, uiCtx, from => {
    uiCtx.home.back(from);
    if (from === 'pause') $('p-stats').focus();
  });
  const questScreen = mountQuests(cardwrap, uiCtx, from => uiCtx.home.back(from));
  const credits = mountCredits(cardwrap, uiCtx);
  const career = mountCareer(cardwrap, uiCtx);
  const notFound = mountNotFound(cardwrap, uiCtx);
  const news = mountNews(cardwrap, uiCtx);
  news.onChange = () => h.match.navigation.schedule();
  const inventory = mountInventory(cardwrap, uiCtx);
  const replays = mountReplays(cardwrap, uiCtx);
  const replayViewer = mountReplayViewer(menuEl, uiCtx);
  const openReplay: ProfileScreens['openReplay'] = (doc: ReplayDoc) => playReplay({ ...h, replays, replayViewer }, doc);
  replayService.setOpener(doc => { void openReplay(doc); });
  const zoomBar = mountZoomBar(menuEl, uiCtx);
  const settingsScreen = mountSettings(cardwrap, uiCtx, zoomBar);
  const adminScreen = mountAdmin(cardwrap, uiCtx, () => uiCtx.home.to('m-step1'));
  // Back without a history entry to step onto: the profile as it was when opened from its header (not a home screen), else the origin's home screen.
  const leaderboardScreen = mountLeaderboard(cardwrap, uiCtx, from => { if (from === 'profile') profileScreen.reopen(); else uiCtx.home.back(from); });
  onAccountCloudChange(() => {
    profileScreen.renderAccount();
    h.account.saveConflictGate.check();
    if (accountCloud?.view.status === 'signed-out' && h.account.identity.view.session) void h.account.identity.refresh();
  });
  const shop = mountShop(cardwrap, uiCtx);
  attachCardDialog(menuEl, cardwrap, [$('wrap'), $('help'), $('version')]);
  attachCardSnap(menuEl, cardwrap);
  return { onboarding, profileScreen, saveConflict, statsScreen, questScreen, credits, career, notFound, news, inventory, replays, replayViewer, zoomBar, settingsScreen, adminScreen, leaderboardScreen, shop, openReplay };
}

async function playReplay(h: ProfileScreensInputs & Pick<ProfileScreens, 'replays' | 'replayViewer'>, doc: ReplayDoc): Promise<void> {
  const { S } = h.core.host;
  const { secret } = h.core.profiles;
  const player = new ReplayPlayer(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
  S.replayPlayer = player; h.context.replayState.loading = true;
  h.routing.router.show('m-replay-viewer');
  // load() decodes and initializes before its first yield; draw never sees an empty match.
  const loading = player.load(doc);
  h.replayViewer.render();
  try {
    await loading;
    if (S.replayPlayer === player) { player.play(); secret('replays'); }
  } catch {
    if (S.replayPlayer === player) { S.replayPlayer = null; h.replays.open(); toast(t('screens.replayViewer.failed')); }
  } finally {
    if (S.replayPlayer === player) { h.context.replayState.loading = false; h.replayViewer.render(); }
  }
}

/** Match area: tournament overlay, control hint, game-over and the online overlays. */
export function mountMatchScreens(h: MatchScreensInputs): MatchScreens {
  const { S, devs, twoHumans } = h.core.host;
  const { uiCtx } = h.context;
  const tournamentOverlay = mountTournamentOverlay(uiCtx);
  const controlHint = mountControlHint();
  /** Finished games of each profile on a seat; guest and bot seats have no profile and pass nothing (#1358). */
  const seatGames = (): number[] => [0, 1].flatMap(i => { const p = h.core.profiles.profileAt(i); return p ? [S.stats[p.id]?.games ?? 0] : []; });
  /** Sets the touch layout from the current settings and flashes the hint while a seated profile is below the game limit; shared by the session and online start paths. */
  const showControlHint: MatchScreens['showControlHint'] = humans => { const hint = controlHint; hint.setSelectedDevice(!twoHumans() && devs[0] !== 'auto' ? devs[0] : null, S.bindings); hint.setTouchJump(S.touchJump); hint.setTouchLayout(S.touchFixed && !twoHumans()); hint.flash(humans && controlHintDue(seatGames())); };
  const tiltHud = mountTiltHud(() => { void h.input.inputApi.tilt.request(); });
  const gameOver = mountGameOver(uiCtx);
  const onlineEnd = mountOnlineEnd(uiCtx);
  // The search indicator keeps clear of the score of the match on screen: the box the HUD draws at camera zoom 1 (#1719).
  const { app } = h.core.host;
  const hud = createHudPresentation();
  const scoreBox = () => {
    const phase = app.session.match.phase;
    const rules = G.ruleInputs(app.session);
    return phase === 'menu' || phase === 'tourney' ? null : scoreBlockBox(fitView, hud.size(), G.effSets(app), appControls.bounds(), !!timeLimitTicks(rules) || catchUpOn(rules) || speedUpOn(rules));
  };
  const quickBar = mountOnlineQuickBar({ ...uiCtx, scoreBox });
  const onlinePause = mountOnlinePause(uiCtx);
  const appControls = mountAppControls(document.body, uiCtx);
  const linkStatus = mountLinkStatus(document.body, () => linkView(app), scoreBox);
  return { tournamentOverlay, controlHint, tiltHud, gameOver, onlineEnd, quickBar, linkStatus, onlinePause, appControls, hud, showControlHint };
}
