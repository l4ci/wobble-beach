import { createSetLanguage } from '../language';
import { inputSelection, runningStats, profileById, profileAt, applyCoopProfiles, applyProfileToPlayer1, secret, profileActions, buyItem, recentUnlocks } from '../profile-service';
import { matchOverview } from '../match-overview';
import { saveSettings } from '../persistence';
import { app, S, blobs, twoHumans, nameOf, applyColors, accountCloud, replayService } from '../host';
import * as G from '../../game/session';
import { onlineMatch } from '../../game/online-match';
import { assignSkins } from '../../game/skins';
import { visibleFeatures } from '../../profile/features';
import { deviceEnv, hasFine, hasCoarse, hasTilt, hasGamepadApi } from '../../ui/device';
import type { UiContext, ProfileFrom } from '../../ui/context';
import type { Handles } from './handles';

/** The UI context every screen reads: session, queries and actions, all resolved lazily against the other areas. */
export function buildUiContext(h: Handles): void {
  h.replayState = { loading: false };
  h.setLanguage = createSetLanguage({ session: S, saveSettings, onAccepted: () => h.navigation.replaceLanguage() });
  h.uiCtx = {
    router: h.router, deviceEnv, accountNudge: h.accountNudge, replays: replayService,
    replayViewer: replayViewerContext(h),
    get hasFine() { return hasFine(); },
    get hasCoarse() { return hasCoarse(); },
    get hasTilt() { return hasTilt(); },
    get hasGamepadApi() { return hasGamepadApi(); },
    admin: { view: h.adminService.view, refresh: () => h.adminService.refresh(), open: () => h.adminScreen.show() },
    account: accountContext(h),
    recentUnlocks,
    statsPreview: { running: runningStats },
    screens: {
      get onboarding() { return h.onboarding; },
      get mainMenu() { return h.mainMenu; },
      get matchSetup() { return h.matchSetup; },
      get tournamentSetup() { return h.tournamentSetup; },
      get gameOver() { return h.gameOver; },
      get shop() { return h.shop; },
      get modeSelect() { return h.modeSelect; },
      get onlineLobby() { return h.onlineLobby; },
      get onlineStatus() { return h.onlineStatus; },
    },
    session: S,
    query: {
      get matchOverview() { return matchOverview(app); },
      inputSelection,
      get phase() { return S.match.phase; }, get menuMode() { return app.ui.menuMode; }, get features() { return visibleFeatures(S); },
      get tiltDenied() { return app.ui.tiltDenied; }, get tiltReady() { return hasTilt() && h.inputApi.tilt.permission() === 'granted'; }, get online() { return onlineMatch(app).view(); }, twoHumans, profileById, profileAt, blobColor: i => blobs[i].color, botName: nameOf,
    },
    actions: actionsContext(h),
    profileActions,
  };
}

function replayViewerContext(h: Handles): UiContext['replayViewer'] {
  return {
    get view() { const p = S.replayPlayer; return { tick: p?.tick ?? 0, length: p?.length ?? 0, playing: p?.playing ?? false, loading: h.replayState.loading, doc: p?.doc ?? null }; },
    toggle: () => { const p = S.replayPlayer; if (p?.playing) p.pause(); else p?.play(); },
    pause: () => S.replayPlayer?.pause(), seek: tick => S.replayPlayer?.seek(tick), step: n => S.replayPlayer?.step(n),
    close: () => { S.replayPlayer?.dispose(); S.replayPlayer = null; h.replayState.loading = false; },
  };
}

function accountContext(h: Handles): UiContext['account'] {
  const { identity } = h;
  return {
    get ready() { return h.account.ready; },
    view: identity.view,
    actions: { logout: () => identity.logout(), confirm: async () => { await identity.confirm(); await identity.settled(); }, requestDeletion: () => identity.requestDeletion(), confirmDeletion: () => identity.confirmDeletion(), dismissDeletion: () => identity.dismissDeletion(), refresh: async () => {
      await identity.refresh(); await identity.settled();
      if (identity.view.session && accountCloud?.view.status === 'signed-out') await accountCloud.connect(identity.view.session);
    }, submitCode: code => identity.submitCode(code), requestLink: async email => { await accountCloud?.hold(); await identity.requestLink(email); } },
    saves: accountCloud ? { view: accountCloud.view, actions: { ...accountCloud, playAsGuest: async () => {
      if (identity.view.session) { await identity.logout(); await identity.settled(); if (identity.view.session) return; }
      identity.discardToken(); await accountCloud?.playAsGuest();
    } } } : undefined,
    open: () => { h.profileScreen.show('step1', 'account'); void accountCloud?.refresh(); },
  };
}

function actionsContext(h: Handles): UiContext['actions'] {
  const { newGame, resumeGame, startMatch, toMainMenu, showTournament, leaveTournament, startOrRestart } = h.session;
  return { requestTilt: () => h.inputApi.tilt.request(), recalibrateTilt: () => h.inputApi.tilt.recalibrate(), saveSettings, applyColors, applyCoopProfiles, applyModeDefaults: () => { h.menu.applyModeDefaults(); G.prepareBotIdentities(app, h.deps.generateBot); assignSkins(app, profileAt); },
    showProfile: (from: ProfileFrom) => h.profileScreen.show(from), showStats: (from, tab) => h.statsScreen.show(from, tab), showSettings: () => { h.settingsUi.showSettings(); },
    returnFromSettings: target => { h.settingsUi.returnFromSettings(target); },
    openCredits: () => h.credits.open(), openNews: id => { h.news.open(id); }, openShop: h.screenNav.openShop, openInventory: h.screenNav.openInventory, openReplays: h.screenNav.openReplays, focusMenuFigure: h.wardrobe.focus, setPurist: h.setPurist, setLanguage: h.setLanguage, buyItem, resumeGame, startMatch, toMainMenu, showTournament,
    applyProfileToPlayer1, secret, newGame, leaveTournament, newRound: startOrRestart, exitToMenu: toMainMenu, online: h.onlineActions };
}
