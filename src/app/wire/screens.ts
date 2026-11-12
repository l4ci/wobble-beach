import { createMenuBrand } from '../../ui/components/menu-brand';
import { secret } from '../profile-service';
import { mountMatchStatus } from '../../ui/components/match-status';
import { mountAppControls } from '../../ui/components/app-controls';
import { matchStatusView } from '../match-status';
import { mountMainMenu } from '../../ui/screens/main-menu';
import { mountModeSelect } from '../../ui/screens/mode-select';
import { mountOnlineLobby } from '../../ui/screens/online-lobby';
import { mountOnlineStatus } from '../../ui/screens/online-status';
import { mountOnlineEnd } from '../../ui/screens/online-end';
import { mountOnlineQuickBar } from '../../ui/screens/online-quick-bar';
import { mountOnlinePause } from '../../ui/screens/online-pause';
import { mountMatchSetup } from '../../ui/screens/match-setup';
import { mountTournamentSetup } from '../../ui/screens/tournament-setup';
import { mountGameOver } from '../../ui/screens/game-over';
import { mountPause } from '../../ui/screens/pause';
import { mountOnboarding } from '../../ui/screens/onboarding';
import { mountProfile } from '../../ui/screens/profile';
import { mountStats } from '../../ui/screens/stats';
import { mountCredits } from '../../ui/screens/credits';
import { mountNotFound } from '../../ui/screens/not-found';
import { mountNews } from '../../ui/screens/news';
import { mountInventory } from '../../ui/screens/inventory';
import { mountShop } from '../../ui/screens/shop';
import { mountAdmin } from '../../ui/screens/admin';
import { mountReplays } from '../../ui/screens/replays';
import { mountReplayViewer } from '../../ui/screens/replay-viewer';
import { mountTournamentOverlay } from '../../ui/screens/tournament-overlay';
import { mountTouchSticks } from '../../ui/screens/touch-sticks';
import { mountControlHint } from '../../ui/screens/control-hint';
import { mountTiltHud } from '../../ui/screens/tilt-hud';
import { mountSettings } from '../../ui/screens/settings';
import { NEWS, type NewsEntry } from '../../data/news';
import { ReplayPlayer } from '../../game/replay-player';
import type { ReplayDoc } from '../../storage/replay-codec';
import { t } from '../../i18n';
import { $, replay } from '../../ui/dom';
import { toast } from '../../ui/components/toast';
import { mountSaveConflict } from '../../ui/components/save-conflict';
import { menuEl } from '../../ui/device';
import { attachCardDialog } from '../card-dialog';
import { app, S, canvas, devs, twoHumans, onAccountCloudChange, accountCloud, replayService } from '../host';
import type { Handles } from './handles';

/** Menu area: the match-flow cards inside `#menu`, mounted in the DOM order of the old index.html. */
export function mountMenuScreens(h: Handles): void {
  h.matchStatus = mountMatchStatus(canvas(), () => matchStatusView(app));
  // Touch-Sticks vor attachInput einhängen (der Input holt #stick/#stick2 per id)
  mountTouchSticks();
  h.mainMenu = mountMainMenu(menuEl, h.uiCtx);
  h.debug.attach({ addNews: entry => { (NEWS as NewsEntry[]).push(entry); h.mainMenu.render(); } });
  h.menuBrandSlot.bind(createMenuBrand($('m-brand'), menuEl));
  h.modeSelect = mountModeSelect(menuEl, h.uiCtx);
  h.matchSetup = mountMatchSetup(menuEl, h.uiCtx);
  h.onlineLobby = mountOnlineLobby(menuEl, h.uiCtx);
  h.onlineStatus = mountOnlineStatus(menuEl, h.uiCtx);
  h.tournamentSetup = mountTournamentSetup(menuEl, h.uiCtx);
  h.pauseMenu = mountPause(menuEl, h.uiCtx);
}

/** Profile area: the card screens in `#cardwrap` (profile, stats, shop, inventory, replays, settings, admin, news, credits). */
export function mountProfileScreens(h: Handles): void {
  // Karten-Screens in #cardwrap (bleibt samt .ptitle in index.html), dann die Body-Geschwister nach #menu: #stick, #stick2, #tour, #version, #toast, #ctrlhint, #help
  const cardwrap = $('cardwrap');
  const { uiCtx } = h;
  h.onboarding = mountOnboarding(cardwrap, uiCtx);
  h.profileScreen = mountProfile(cardwrap, uiCtx, () => h.closePlayer());
  h.saveConflict = mountSaveConflict(document.body, uiCtx, { onLater: conflict => h.saveConflictGate.later(conflict) });
  h.statsScreen = mountStats(cardwrap, uiCtx, from => {
    if (from === 'profile') h.profileScreen.reopen('settings');
    else if (from === 'pause') { h.router.show('m-pause'); h.pauseMenu.render(); h.menu.syncButton(); replay($('m-pause'), true); $('p-stats').focus(); }
    else { h.router.show('m-step1'); h.mainMenu.render(); replay($('m-step1'), true); }
  });
  h.credits = mountCredits(cardwrap, uiCtx);
  h.notFound = mountNotFound(cardwrap, uiCtx);
  h.news = mountNews(cardwrap, uiCtx);
  h.news.onChange = () => h.navigation.schedule();
  h.inventory = mountInventory(cardwrap, uiCtx);
  h.replays = mountReplays(cardwrap, uiCtx);
  h.replayViewer = mountReplayViewer(menuEl, uiCtx);
  h.openReplay = doc => openReplay(h, doc);
  replayService.setOpener(doc => { void h.openReplay(doc); });
  h.settingsScreen = mountSettings(cardwrap, uiCtx);
  h.adminScreen = mountAdmin(cardwrap, uiCtx, () => { h.mainMenu.render(); h.router.show('m-step1'); });
  onAccountCloudChange(() => {
    h.profileScreen.renderAccount();
    h.saveConflictGate.check();
    if (accountCloud?.view.status === 'signed-out' && h.identity.view.session) void h.identity.refresh();
  });
  h.shop = mountShop(cardwrap, uiCtx);
  attachCardDialog(menuEl, cardwrap, [$('wrap'), $('help'), $('version')]);
}

async function openReplay(h: Handles, doc: ReplayDoc): Promise<void> {
  const player = new ReplayPlayer(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
  S.replayPlayer = player; h.replayState.loading = true;
  h.router.show('m-replay-viewer');
  // load() decodes and initializes before its first yield; draw never sees an empty match.
  const loading = player.load(doc);
  h.replayViewer.render();
  try {
    await loading;
    if (S.replayPlayer === player) { player.play(); secret('replays'); }
  } catch {
    if (S.replayPlayer === player) { S.replayPlayer = null; h.replays.open(); toast(t('screens.replayViewer.failed')); }
  } finally {
    if (S.replayPlayer === player) { h.replayState.loading = false; h.replayViewer.render(); }
  }
}

/** Match area: tournament overlay, control hint, game-over and the online overlays. */
export function mountMatchScreens(h: Handles): void {
  const { uiCtx } = h;
  h.tournamentOverlay = mountTournamentOverlay(uiCtx);
  h.controlHint = mountControlHint();
  /** Sets the touch layout from the current settings and flashes the hint; shared by the session and online start paths. */
  h.showControlHint = humans => { const hint = h.controlHint; hint.setSelectedDevice(!twoHumans() && devs[0] !== 'auto' ? devs[0] : null); hint.setTouchJump(S.touchJump); hint.setTouchLayout(S.touchFixed && !twoHumans()); hint.flash(humans); };
  h.tiltHud = mountTiltHud(() => { void h.inputApi.tilt.request(); });
  h.gameOver = mountGameOver(uiCtx);
  h.onlineEnd = mountOnlineEnd(uiCtx);
  h.quickBar = mountOnlineQuickBar(uiCtx);
  h.onlinePause = mountOnlinePause(uiCtx);
  h.appControls = mountAppControls(document.body, uiCtx);
}
