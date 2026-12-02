import { itemSeasons, seasonRemainingMs } from '../seasons';
import { createSetLanguage } from '../language';
import { createFullscreen } from '../fullscreen';
import { matchOverview } from '../match-overview';
import { createWeeklyEventPorts } from '../weekly-event';
import { clearWeeklyEvent } from '../../game/weekly-event';
import { clearCareer, selectCareer } from '../../game/career';
import { careerState } from '../../profile/career';
import * as G from '../../game/session';
import { onlineMatch, onlineView } from '../../game/online-match';
import { assignSkins } from '../../game/skins';
import { visibleFeatures } from '../../profile/features';
import { COSMETIC_SETS } from '../../data/cosmetic-sets';
import { deviceEnv, hasFine, hasCoarse, hasTilt, hasGamepadApi } from '../../ui/device';
import { currentCourtZoomFloor } from '../../render/view';
import type { UiContext, ProfileFrom } from '../../ui/context';
import type { AccountGroup } from './account';
import type { MatchGroup } from './match';
import type { OnlineGroup } from './online';
import type { RoutingGroup } from './routing';
import type { MenuScreens, ProfileScreens, MatchScreens } from './screens';
import type { InputGroup } from './input';
import type { MenuGroup } from './menu';
import type { AppCore } from '../core';
import type { Bindings } from '../../config/bindings';
import type { DestinationState } from '../navigation/wire';

export interface UiContextGroup {
  setLanguage: ReturnType<typeof createSetLanguage>;
  replayState: { loading: boolean };
  uiCtx: UiContext;
}

interface UiContextInputs {
  core: AppCore;
  destination: { dest: DestinationState };
  account: Pick<AccountGroup, 'accountNudge' | 'adminService' | 'identity' | 'account' | 'saveConflictGate' | 'board' | 'leaderboard' | 'rating' | 'economy' | 'achievementRewards' | 'referralUi' | 'referralOffer'>;
  match: Pick<MatchGroup, 'session' | 'deps' | 'matchAdmissionSlot'>;
  online: Pick<OnlineGroup, 'onlineActions'>;
  routing: Pick<RoutingGroup, 'router' | 'home' | 'screenNav' | 'wardrobe' | 'setPurist'>;
  menuScreens: Pick<MenuScreens, 'mainMenu' | 'matchSetup' | 'tournamentSetup' | 'modeSelect' | 'onlineLobby' | 'onlineStatus'>;
  profileScreens: Pick<ProfileScreens, 'adminScreen' | 'onboarding' | 'shop' | 'profileScreen' | 'statsScreen' | 'questScreen' | 'credits' | 'news' | 'leaderboardScreen'>;
  matchScreens: Pick<MatchScreens, 'gameOver'>;
  input: Pick<InputGroup, 'inputApi' | 'settingsUi'>;
  navigation: Pick<MatchGroup, 'navigation'>;
  menu: Pick<MenuGroup, 'menu'>;
}

/** Shared screen context: routing/account/session already exist; screen, menu and input callbacks close the bootstrap cycles. */
export function buildUiContext(h: UiContextInputs): UiContextGroup {
  const { app, S, blobs, twoHumans, nameOf, replayService } = h.core.host;
  const { saveSettings } = h.core.persistence;
  const { quests } = h.core.quests;
  const { inputSelection, runningStats, profileById, profileAt, profileActions, recentUnlocks, buySet, equipSet, claimQuest } = h.core.profiles;
  const replayState = { loading: false };
  const economy = h.account.economy;   // only with an account API; the screens then show their own numbers
  const setLanguage = createSetLanguage({ session: S, saveSettings, onAccepted: () => h.navigation.navigation.replaceLanguage() });
  const weeklyEvent = createWeeklyEventPorts({
    session: S, now: () => h.online.onlineActions.eventNow?.() ?? Date.now(),
    online: {
      currentEvent: () => h.online.onlineActions.currentEvent?.() ?? Promise.reject(new Error('Event server is unavailable')),
      quick: playlist => h.online.onlineActions.quick(playlist),
      host: (rules, playlist) => h.online.onlineActions.host(rules, playlist),
    },
    startMatch: () => h.match.session.startMatch(),
    openEvent: () => {
      if (S.match.phase !== 'menu') h.match.session.toMainMenu();
      h.routing.router.show('m-sub');
      h.menuScreens.modeSelect.render();
      h.menuScreens.modeSelect.openEvent?.();
    },
    openOnline: from => h.menuScreens.onlineStatus.open(from),
  });
  h.match.matchAdmissionSlot.bind(weeklyEvent.admitNewMatch);
  const uiCtx: UiContext = {
    fullscreen: createFullscreen({
      document, settings: S, repository: h.core.host.deviceRepo,
      offerContext: () => {
        const online = onlineView(S);
        return {
          url: h.destination.dest.pendingDestination?.url ?? location.href,
          onlineFlow: online.conn.phase !== 'idle' || online.phase !== 'idle',
        };
      },
    }),
    referralOffer: h.account.referralOffer,
    weeklyEvent: weeklyEvent.ports,
    // A career match (#1725) needs a profile, and only the next or a beaten opponent of its progress starts.
    career: {
      start: id => {
        const p = S.profile, view = careerState(p ? S.stats[p.id]?.careerStep ?? 0 : 0);
        const slot = view.leagues.flatMap(l => l.opponents).find(o => o.opponent.id === id);
        if (!p || !slot || slot.state === 'locked') return;
        selectCareer(S, id);
        h.match.session.startMatch();
      },
    },
    achievementRewards: h.account.achievementRewards,
    router: h.routing.router, home: h.routing.home, deviceEnv, accountNudge: h.account.accountNudge, replays: replayService,
    replayViewer: replayViewerContext(h.core, replayState),
    viewZoom: {
      stored: () => S.viewZoom ?? 1, floor: currentCourtZoomFloor,
      preview: zoom => { S.viewZoomPreview = zoom; },
      save: zoom => { S.viewZoom = zoom < 1 ? zoom : undefined; void saveSettings(); },
    },
    get hasFine() { return hasFine(); },
    get hasCoarse() { return hasCoarse(); },
    get hasTilt() { return hasTilt(); },
    get hasGamepadApi() { return hasGamepadApi(); },
    // The input layer is wired after the screens: read it on use.
    bindingPad: { capture: (onButton, onCancel) => h.input.inputApi.pad.capture(onButton, onCancel), state: () => h.input.inputApi.pad.state() },
    admin: { view: h.account.adminService.view, refresh: () => h.account.adminService.refresh(), loadAccounts: cursor => h.account.adminService.loadAccounts(cursor), open: () => h.profileScreens.adminScreen.show() },
    account: accountContext(h),
    board: { view: () => h.account.board.view(), setHidden: v => h.account.board.setHidden(v), choose: id => h.account.board.choose(id) },
    leaderboard: {
      view: () => h.account.leaderboard.view(), refresh: opts => h.account.leaderboard.refresh(opts),
      open: screen => h.account.leaderboard.open(screen), close: () => h.account.leaderboard.close(),
      scope: () => h.account.leaderboard.scope(), select: scope => h.account.leaderboard.select(scope),
    },
    rating: h.account.rating,
    referrals: { view: () => h.account.referralUi.view(), refresh: () => h.account.referralUi.refresh() },
    ...(economy ? { economy: { shown: id => economy.shown(id), mode: id => economy.mode(id), busy: id => economy.busy(id) } } : {}),
    // The claim runs through the profile layer, which announces a lifetime-gold tier the quest gold crosses (#1408).
    quests: { ...quests, claim: claimQuest },
    recentUnlocks,
    statsPreview: { running: runningStats },
    screens: {
      get onboarding() { return h.profileScreens.onboarding; },
      get mainMenu() { return h.menuScreens.mainMenu; },
      get matchSetup() { return h.menuScreens.matchSetup; },
      get tournamentSetup() { return h.menuScreens.tournamentSetup; },
      get gameOver() { return h.matchScreens.gameOver; },
      get shop() { return h.profileScreens.shop; },
      get modeSelect() { return h.menuScreens.modeSelect; },
      get onlineLobby() { return h.menuScreens.onlineLobby; },
      get onlineStatus() { return h.menuScreens.onlineStatus; },
    },
    session: S,
    query: {
      itemSeasons,
      itemSeasonRemaining: seasonRemainingMs,
      get matchOverview() { return matchOverview(app); },
      get matchScore() { return { sets: S.match.sets, setScores: S.match.setScores, stats: S.match.stats }; },
      inputSelection,
      get phase() { return S.match.phase; }, get menuMode() { return app.ui.menuMode; }, get features() { return visibleFeatures(S); },
      get tiltDenied() { return app.ui.tiltDenied; }, get tiltReady() { return hasTilt() && h.input.inputApi.tilt.permission() === 'granted'; }, get online() { return onlineMatch(app).view(); }, twoHumans, profileById, profileAt, blobColor: i => blobs[i].color, botName: nameOf,
    },
    actions: actionsContext(h, setLanguage),
    profileActions,
    sets: { list: COSMETIC_SETS, buySet, equipSet },
  };
  return { setLanguage, replayState, uiCtx };
}

function replayViewerContext(core: AppCore, replayState: UiContextGroup['replayState']): UiContext['replayViewer'] {
  const { S } = core.host;
  return {
    get view() { const p = S.replayPlayer; return { tick: p?.tick ?? 0, length: p?.length ?? 0, playing: p?.playing ?? false, loading: replayState.loading, doc: p?.doc ?? null }; },
    toggle: () => { const p = S.replayPlayer; if (p?.playing) p.pause(); else p?.play(); },
    pause: () => S.replayPlayer?.pause(), seek: tick => S.replayPlayer?.seek(tick), step: n => S.replayPlayer?.step(n),
    close: () => { S.replayPlayer?.dispose(); S.replayPlayer = null; replayState.loading = false; },
  };
}

function accountContext(h: UiContextInputs): UiContext['account'] {
  const { accountCloud } = h.core.host;
  const { identity } = h.account;
  return {
    get ready() { return h.account.account.ready; },
    view: identity.view,
    actions: { logout: () => identity.logout(), confirm: async () => { await identity.confirm(); await identity.settled(); }, requestDeletion: () => identity.requestDeletion(), confirmDeletion: () => identity.confirmDeletion(), dismissDeletion: () => identity.dismissDeletion(), refresh: async () => {
      await identity.refresh(); await identity.settled();
      if (identity.view.session && accountCloud?.view.status === 'signed-out') await accountCloud.connect(identity.view.session);
    }, submitCode: code => identity.submitCode(code), requestLink: async email => { await accountCloud?.hold(); await identity.requestLink(email); } },
    saves: accountCloud ? { view: accountCloud.view, actions: accountCloud } : undefined,
    openConflict: () => h.account.saveConflictGate.open(),
    open: () => { h.profileScreens.profileScreen.show('step1', 'account'); void accountCloud?.refresh(); },
  };
}

function actionsContext(h: UiContextInputs, setLanguage: UiContextGroup['setLanguage']): UiContext['actions'] {
  const { app, S, applyColors } = h.core.host;
  const { saveSettings } = h.core.persistence;
  const { profileAt, applyCoopProfiles, applyProfileToPlayer1, secret, buyItem } = h.core.profiles;
  const { newGame, resumeGame, startMatch, toMainMenu, showTournament, leaveTournament, startOrRestart } = h.match.session;
  const saveBindings = async (b: Bindings): Promise<boolean> => {
    S.bindings = b;   // the input adapters read the session table on every event
    h.menu.menu.refreshHelp();
    return (await saveSettings()).ok;
  };
  return { requestTilt: () => h.input.inputApi.tilt.request(), recalibrateTilt: () => h.input.inputApi.tilt.recalibrate(), saveSettings, saveBindings, applyColors, applyCoopProfiles, applyModeDefaults: () => { clearWeeklyEvent(S); clearCareer(S); h.menu.menu.applyModeDefaults(); G.prepareBotIdentities(app, h.match.deps.generateBot); assignSkins(app, profileAt); },
    showProfile: (from: ProfileFrom) => h.profileScreens.profileScreen.show(from), showQuests: (from, opener) => h.profileScreens.questScreen.open(from, opener), showStats: (from, tab) => h.profileScreens.statsScreen.show(from, tab), showSettings: () => { h.input.settingsUi.showSettings(); },
    returnFromSettings: target => { h.input.settingsUi.returnFromSettings(target); },
    openCredits: () => h.profileScreens.credits.open(), openNews: id => { h.profileScreens.news.open(id); }, openLeaderboard: from => h.profileScreens.leaderboardScreen.show(from), openShop: h.routing.screenNav.openShop, openInventory: h.routing.screenNav.openInventory, openReplays: h.routing.screenNav.openReplays, focusMenuFigure: h.routing.wardrobe.focus, setPurist: h.routing.setPurist, setLanguage, buyItem, resumeGame, startMatch, toMainMenu, showTournament,
    applyProfileToPlayer1, secret, newGame, leaveTournament, newRound: startOrRestart, exitToMenu: toMainMenu, online: h.online.onlineActions };
}
