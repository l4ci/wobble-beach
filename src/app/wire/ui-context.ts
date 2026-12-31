import { selectTeam } from '../../game/team-match';
import { defaultSkinRef } from '../../config/skin';
import { DEFAULT_COLOR } from '../../data/colors';
import { connectedPads, loadTeamCode, teamPad } from '../team-load';
import { t } from '../../i18n';
import { itemSeasons, seasonRemainingMs } from '../seasons';
import { createSetLanguage } from '../language';
import { createFullscreen } from '../fullscreen';
import { matchOverview, matchScoreOf } from '../match-overview';
import { createWeeklyEventPorts } from '../weekly-event';
import { clearMatchVariant } from '../../game/match-variant';
import { careerStartable, selectCareer } from '../../game/career';
import { playtestRules, selectPlaytest } from '../../game/playtest';
import { runMatch } from '../../game/run-match';
import { loadFailed } from '../load-failed';
import { loadPlaytestCode } from '../playtest-load';
import * as G from '../../game/session';
import { onlineMatch, onlineView } from '../../game/online-match';
import { assignSkins } from '../../game/skins';
import { visibleFeatures } from '../../profile/features';
import { COSMETIC_SETS } from '../../data/cosmetic-sets';
import { deviceEnv, hasFine, hasCoarse, hasTilt, hasGamepadApi } from '../../ui/device';
import { currentCourtZoomFloor, view } from '../../render/view';
import { GROUND } from '../../config/constants';
import { figureCategory } from '../../game/wardrobe-figure';
import type { UiContext } from '../../ui/context';
import type { CloudPorts } from '../../ui/contracts/cloud';
import type { LiveWatchUi } from '../../ui/contracts/live-watch';
import { FRIENDS_CAN_WATCH } from '../../config/net';
import { spectatorChoice } from '../../ui/components/spectator-choice';
import type { CupUi } from '../../ui/contracts/online-tournament';
import type { PerfEntryUi } from '../../ui/contracts/perf';
import type { OutfitUi } from '../../ui/contracts/cosmetic-sets';
import type { ChallengesUi } from '../../ui/contracts/challenges';
import type { TourInvitesUi } from '../../ui/contracts/tour-invites';
import type { AccountGroup } from './account';
import type { MatchGroup } from './match';
import type { OnlineGroup } from './online';
import type { RoutingGroup } from './routing';
import type { MenuScreens, ProfileScreens } from './screens';
import type { InputGroup } from './input';
import type { MenuGroup } from './menu';
import type { AppCore } from '../core';
import type { Bindings } from '../../config/bindings';
import type { Destinations } from '../navigation/destinations';
import { againMode, firstMatchDue } from '../../profile/play-history';
import { playAgain } from '../play-again';
import { toast } from '../../ui/components/toast';
import { startNextCareer } from '../../ui/screens/career-model';
import { openMatchReason } from '../../ui/components/open-match-notice';
import { onlineCardModel } from '../../ui/components/online-card';

export interface UiContextGroup {
  setLanguage: ReturnType<typeof createSetLanguage>;
  replayState: { loading: boolean };
  uiCtx: UiContext;
}

interface UiContextInputs {
  live: LiveWatchUi;
  cup: CupUi;
  invites?: TourInvitesUi;
  perf: PerfEntryUi;
  challenges?: ChallengesUi;
  core: AppCore;
  destination: { dest: Destinations };
  account: Pick<AccountGroup, 'accountNudge' | 'adminService' | 'identity' | 'account' | 'saveConflictGate' | 'board' | 'leaderboard' | 'publicProfiles' | 'friends' | 'rating' | 'economy' | 'achievementRewards' | 'push' | 'referralUi' | 'referralOffer'>;
  match: Pick<MatchGroup, 'session' | 'bonusRun' | 'deps' | 'matchDay' | 'matchAdmissionSlot' | 'openMatches'>;
  online: Pick<OnlineGroup, 'online' | 'onlineActions' | 'eventNow' | 'returns'>;
  routing: Pick<RoutingGroup, 'router' | 'home' | 'screenNav' | 'wardrobe' | 'setPurist' | 'replayViewer' | 'replayState'>;
  menuScreens: Pick<MenuScreens, 'mainMenu' | 'matchSetup' | 'tournamentSetup' | 'modeSelect' | 'onlineLobby' | 'onlineStatus'>;
  profileScreens: Pick<ProfileScreens, 'openSharedReplay' | 'lazy' | 'teamScreen' | 'bonusRunScreen' | 'watchView' | 'rankedChoice' | 'playtestScreen' | 'adminScreen' | 'onboarding' | 'profileScreen' | 'questScreen' | 'credits' | 'feedbackScreen' | 'career' | 'news' | 'accountScreen' | 'newProfileScreen' | 'leaderboardScreen' | 'playerScreen' | 'friendsScreen' | 'ownProfileScreen'>;
  input: Pick<InputGroup, 'inputApi' | 'settingsUi'>;
  navigation: Pick<MatchGroup, 'navigation'>;
  menu: Pick<MenuGroup, 'menu'>;
}

/** Shared screen context: routing/account/session already exist; screen, menu and input callbacks close the bootstrap cycles. */
export function buildUiContext(h: UiContextInputs): UiContextGroup {
  const { app, S, blobs, twoHumans, nameOf, replayService } = h.core.host;
  const { saveSettings } = h.core.persistence;
  const { quests } = h.core.quests;
  const { inputSelection, runningStats, profileById, profileAt, profileActions, recentUnlocks, buySet, equipSet, saveOutfit, wearOutfit, previewOutfit, claimQuest } = h.core.profiles;
  const economy = h.account.economy;   // only with an account API; the screens then show their own numbers
  const setLanguage = createSetLanguage({ session: S, saveSettings, onAccepted: () => h.navigation.navigation.replaceLanguage() });
  const weeklyEvent = createWeeklyEventPorts({
    session: S, now: h.online.eventNow,
    online: {
      currentEvent: () => h.online.onlineActions.currentEvent?.() ?? Promise.reject(new Error('Event server is unavailable')),
      quick: playlist => h.online.onlineActions.quick(playlist),
      host: (rules, playlist) => h.online.onlineActions.host(rules, playlist),
    },
    startMatch: () => h.match.session.startMatch(),
    startClosed: () => h.match.session.openClosesStart(),
    botBlocked: () => (h.match.openMatches.view() ? t('screens.menu.openMatchBlocked') : null),
    openEvent: () => {
      if (S.match.phase !== 'menu') h.match.session.toMainMenu();
      h.routing.router.show('m-step1');
      h.menuScreens.mainMenu.render();
      h.menuScreens.mainMenu.openEvent();
    },
    openOnline: from => h.menuScreens.onlineStatus.open(from),
  });
  h.match.matchAdmissionSlot.bind(weeklyEvent.admitNewMatch);
  // Back in the viewer and the screen-leave table close through the same port (built with the routing).
  const { replayViewer, replayState } = h.routing;
  // Every port bound to the account service (#2227). The wiring always has the account group, so `cloud` is set; only the
  // economy needs an account API.
  const cloud: CloudPorts = {
    admin: { view: h.account.adminService.view, refresh: () => h.account.adminService.refresh(), loadAccounts: cursor => h.account.adminService.loadAccounts(cursor), loadConnections: () => h.account.adminService.loadConnections(), loadPlaytest: query => h.account.adminService.loadPlaytest(query), loadPlaytestNumbers: () => h.account.adminService.loadPlaytestNumbers(), savePlaytestNumbers: (numbers, from) => h.account.adminService.savePlaytestNumbers(numbers, from),
      feedback: () => import('../admin-feedback').then(m => m.adminFeedback(h)),
      open: () => h.profileScreens.adminScreen.show() },
    account: accountContext(h),
    board: { view: () => h.account.board.view(), setVisibility: v => h.account.board.setVisibility(v), choose: id => h.account.board.choose(id), publicIdOf: id => h.account.board.publicIdOf(id) },
    leaderboard: {
      refreshPlace: () => h.account.leaderboard.refreshPlace(), rankedEnded: () => h.account.leaderboard.rankedEnded(),
      view: () => h.account.leaderboard.view(), refresh: opts => h.account.leaderboard.refresh(opts),
      open: screen => h.account.leaderboard.open(screen), close: () => h.account.leaderboard.close(),
      scope: () => h.account.leaderboard.scope(), select: scope => h.account.leaderboard.select(scope),
      mode: () => h.account.leaderboard.mode(), selectMode: mode => h.account.leaderboard.selectMode(mode), lastMode: () => h.account.leaderboard.lastMode(),
    },
    publicProfiles: h.account.publicProfiles,
    ...(h.account.push ? { alerts: h.account.push } : {}),
    friends: h.account.friends,
    // Add friend on the online end board (#2326): the opponent's public id the server confirmed for the match.
    friendOffer: { publicId: () => h.online.online.service?.peerPublicId() ?? null, send: id => h.account.friends.send(id) },
    rating: h.account.rating,
    referrals: { view: () => h.account.referralUi.view(), refresh: () => h.account.referralUi.refresh(), freshen: () => h.account.referralUi.freshen() },
    ...(economy ? { economy: { shown: id => economy.shown(id), mode: id => economy.mode(id), offline: () => economy.offline(), unconfirmed: () => economy.unconfirmed(), busy: id => economy.busy(id) } } : {}),
  };
  /** Starts a playtest with the active numbers (#3065): asks first when the last answer is old, and not at all once the player went elsewhere. */
  let asking = false;
  const withActiveNumbers = async (start: () => void): Promise<void> => {
    if (asking) return;
    asking = true;
    const from = h.routing.router.visible();   // the card, or the PLAY panel (#3084), which opens without the code of the playtest
    try {
      if (from === 'm-sub') {   // the card stands ready after the match: loaded only then, the home screen would show first and end the way back
        await h.profileScreens.lazy.ready('m-playtest');
        await uiCtx.playtest?.load();
      }
      await uiCtx.playtest?.feedback?.refresh();
    } catch { loadFailed(() => { if (h.routing.router.visible() === from) void withActiveNumbers(start); }, false); return; } finally { asking = false; }
    if (h.routing.router.visible() === from) start();
  };
  let playtestLevel: number | null = null, playtestLoad: Promise<void> | null = null;
  const loadPlaytest = async (): Promise<void> => {
    const m = await loadPlaytestCode(h.input.inputApi, S);
    const feedback = m.playtestFeedback(S);
    if (feedback) { uiCtx.playtest!.feedback = feedback; await feedback.refresh(); }
  };
  const uiCtx: UiContext = {
    fullscreen: createFullscreen({
      document, settings: S, repository: h.core.host.deviceRepo,
      offerContext: () => {
        const online = onlineView(S);
        return {
          url: h.destination.dest.view.pendingDestination?.url ?? location.href,
          onlineFlow: online.conn.phase !== 'idle' || online.phase !== 'idle',
          firstMatch: firstMatchDue(S),
        };
      },
    }),
    referralOffer: h.account.referralOffer,
    weeklyEvent: weeklyEvent.ports,
    openMatch: {
      run: {
        view: () => h.match.bonusRun.now(), go: () => { h.profileScreens.bonusRunScreen.open(); },
        // A failed load shows on the screen itself, and the run goes on.
        stop: () => { void h.match.bonusRun.load().then(c => { c.stop(); }, () => undefined).then(() => { h.profileScreens.bonusRunScreen.open(); }); },
      },
      view: () => h.match.openMatches.view(), now: () => Date.now(), continue: () => h.match.session.continueOpenMatch(), giveUp: () => h.match.session.giveUpOpenMatch(), online: () => h.online.returns.at },
    // A career match (#1725) needs a profile and no Purist, and only the next or a beaten opponent of its progress starts.
    career: {
      start: id => {
        if (!careerStartable(S, id) || h.match.session.openClosesStart()) return;
        selectCareer(S, id);
        h.match.session.startMatch();
      },
      open: from => h.profileScreens.career.open(from),
    },
    playtest: {
      level: () => playtestLevel ?? S.level, pickLevel: level => { playtestLevel = level; },
      // The board opens as from the lobby: without a history both lead back to the play screens.
      online: {
        quick: () => { void withActiveNumbers(() => { h.online.onlineActions.quick(undefined, true); h.menuScreens.onlineStatus.open('play'); }); },
        friend: () => { void withActiveNumbers(() => { h.online.onlineActions.host(playtestRules(S)); h.menuScreens.onlineStatus.open('lobby'); }); },
      },
      // Once for the card and the panel: a second port would keep its own votes.
      load: () => playtestLoad ??= loadPlaytest().catch((error: unknown) => { playtestLoad = null; throw error; }),
      trial: {
        start: (trial, wanted) => h.match.session.startTrial(trial, { load: () => loadPlaytestCode(h.input.inputApi, S), wanted }),
        leave: () => { h.match.session.leaveTrial(); },
        watch: show => { h.match.session.watchTrial(show); },
      },
      startBot: level => {
        void withActiveNumbers(() => {
          if (h.match.session.openClosesStart()) return;
          selectPlaytest(S, level);
          h.match.session.startMatch();
        });
      },
    },
    team: {
      load: () => loadTeamCode(h.input.inputApi, S),
      own: () => ({ name: S.profile?.name ?? S.playerNames[0], color: S.profile?.color ?? DEFAULT_COLOR, skin: S.profile?.skin ?? defaultSkinRef() }),
      pads: () => connectedPads().map(p => p.index),
      padsChanged: redraw => { addEventListener('gamepadconnected', redraw); addEventListener('gamepaddisconnected', redraw); },
      padJump: take => { teamPad.take = take; },
      start: ({ bots, level, ...players }) => {
        selectTeam(S, bots, level, players);
        h.match.session.startMatch();
      },
    },
    bonusRun: {
      load: async () => { uiCtx.bonusRun!.course = await h.match.bonusRun.load(); },
      playing: () => runMatch(S) !== null, now: () => h.match.bonusRun.now(), open: () => { h.profileScreens.bonusRunScreen.open(); },
    },
    achievementRewards: h.account.achievementRewards,
    router: h.routing.router, home: h.routing.home, deviceEnv, accountNudge: h.account.accountNudge, replays: replayService,
    replayViewer, live: h.live, cup: h.cup, invites: h.invites, perf: h.perf,
    viewZoom: {
      stored: () => S.viewZoom ?? 1, floor: currentCourtZoomFloor,
      preview: zoom => { S.viewZoomPreview = zoom; },
      save: zoom => { S.viewZoom = zoom < 1 ? zoom : undefined; void saveSettings(); },
    },
    ...(FRIENDS_CAN_WATCH ? { spectators: spectatorChoice({ none: () => S.noSpectators === true, choose: none => { S.noSpectators = none || undefined; void saveSettings(); } }) } : {}),
    get hasFine() { return hasFine(); },
    get hasCoarse() { return hasCoarse(); },
    get hasTilt() { return hasTilt(); },
    get hasGamepadApi() { return hasGamepadApi(); },
    // The input layer is wired after the screens: read it on use.
    bindingPad: { capture: (onButton, onCancel) => h.input.inputApi.pad.capture(onButton, onCancel), state: () => h.input.inputApi.pad.state() },
    padClaim: {
      fallback: () => h.input.inputApi.pad.fallback(),
      lost: () => h.input.inputApi.pad.lost(),
      state: () => { const st = h.input.inputApi.pad.state(); return { needed: st.claimNeeded, sides: st.sides }; },
      claim: (side, onClaimed, onCancel, live) => {
        const pad = h.input.inputApi.pad;
        return pad.claim(p => { pad.assign(side, p.index); onClaimed(pad.state().sides); }, onCancel, live);
      },
    },
    cloud,
    challenges: h.challenges,
    // The claim runs through the profile layer, which announces a lifetime-gold tier the quest gold crosses (#1408).
    quests: { ...quests, claim: claimQuest },
    recentUnlocks,
    statsPreview: { running: runningStats },
    screens: {
      get onboarding() { return h.profileScreens.onboarding; },
      get mainMenu() { return h.menuScreens.mainMenu; },
      get matchSetup() { return h.menuScreens.matchSetup; },
      whenMatchSetup: then => { h.profileScreens.lazy.when('m-step2', then); },
      whenTournament: then => { h.profileScreens.lazy.when('m-tour', () => { h.profileScreens.lazy.when('tour', then); }); },
      get tournamentSetup() { return h.menuScreens.tournamentSetup; },
      get modeSelect() { return h.menuScreens.modeSelect; },
      get onlineLobby() { return h.menuScreens.onlineLobby; },
      get onlineStatus() { return h.menuScreens.onlineStatus; },
    },
    session: S,
    query: {
      itemSeasons,
      itemSeasonRemaining: seasonRemainingMs,
      get matchOverview() { return matchOverview(app); },
      get matchScore() { return matchScoreOf(S); },
      inputSelection,
      get phase() { return S.match.phase; }, get menuMode() { return app.ui.menuMode; }, get features() { return visibleFeatures(S); },
      get tiltDenied() { return app.ui.tiltDenied; }, get tiltReady() { return hasTilt() && h.input.inputApi.tilt.permission() === 'granted'; }, get online() { return onlineMatch(app).view(); }, twoHumans, profileById, profileAt, blobColor: i => blobs[i].color, sideColor: i => G.sideColor(app, i), botName: nameOf,
      figureCategoryAt: (x, y) => figureCategory((x - view.ox) / view.s - blobs[0].x, (y - view.oy) / view.s - GROUND),
    },
    actions: {
      ...actionsContext(h, setLanguage),
      playAgain: () => playAgain({
        mode: () => againMode(S, { career: visibleFeatures(S).career }),   // without the device: `select` says why 1v1 cannot start
        closed: () => openMatchReason(uiCtx.openMatch), notice: toast,
        career: () => startNextCareer(uiCtx.career!, S),
        online: {
          free: () => onlineCardModel(onlineView(S), null).quick.disabled === false,
          quick: () => { h.online.onlineActions.quick(); h.menuScreens.onlineStatus.open('menu'); },
          card: () => { h.menuScreens.modeSelect.returnFocus('oc-retry'); h.routing.router.show('m-sub'); h.menuScreens.modeSelect.render(); },
        },
        start: mode => h.menuScreens.modeSelect.select(mode, true, true),
      }),
    },
    profileActions,
    sets: { list: COSMETIC_SETS, buySet, equipSet },
    outfits: {
      state: () => outfitState(cloud.account), save: slot => { if (outfitState(cloud.account) === 'on') saveOutfit(slot); },
      wear: wearOutfit, preview: previewOutfit, signIn: () => cloud.account.open(),
    },
  };
  return { setLanguage, replayState, uiCtx };
}

/**
 * Whether the profile can hold own sets (#2687): the local save belongs to an account, which stays true offline. A deleted account
 * leaves its save on the device without a sync, so its player counts as one without an account. A session whose save is not joined
 * yet, or a first session read without an answer, shows neither the slots nor the invitation.
 */
export function outfitState(account: Pick<CloudPorts['account'], 'ready' | 'view' | 'saves'>): ReturnType<OutfitUi['state']> {
  const deleted = account.saves?.view.status === 'disabled';
  if (account.saves?.view.scope && !deleted) return 'on';
  return account.view.enabled && account.ready && (deleted || !account.view.session) ? 'signed-out' : 'off';
}

/** Paints an open wardrobe again when the answer of `outfitState` changed, and only then: most account events are quiet sync passes. */
export function followOutfitState(state: () => ReturnType<OutfitUi['state']>, wardrobe: { el: Pick<HTMLElement, 'hidden'>; render(): void }): () => void {
  let shown = state();
  return () => {
    const now = state(); if (now === shown) return;
    shown = now;
    if (!wardrobe.el.hidden) wardrobe.render();
  };
}

function accountContext(h: UiContextInputs): CloudPorts['account'] {
  const { accountCloud } = h.core.host;
  const { identity } = h.account;
  return {
    get ready() { return h.account.account.ready; },
    view: identity.view,
    actions: { logout: () => identity.logout(), confirm: async () => { await identity.confirm(); await identity.settled(); }, requestDeletion: () => identity.requestDeletion(), confirmDeletion: () => identity.confirmDeletion(), dismissDeletion: () => identity.dismissDeletion(),
    requestSignOutOthers: () => identity.requestSignOutOthers(), confirmSignOutOthers: code => identity.confirmSignOutOthers(code), dismissSignOutOthers: () => identity.dismissSignOutOthers(), refresh: async () => {
      await identity.refresh(); await identity.settled();
      if (identity.view.session && accountCloud?.view.status === 'signed-out') await accountCloud.connect(identity.view.session);
    }, submitCode: code => identity.submitCode(code), requestLink: async email => { await accountCloud?.hold(); return identity.requestLink(email); } },
    saves: accountCloud ? { view: accountCloud.view, actions: accountCloud } : undefined,
    openConflict: () => h.account.saveConflictGate.open(),
    open: section => { h.profileScreens.accountScreen.show(section); void accountCloud?.refresh(); },
  };
}

function actionsContext(h: UiContextInputs, setLanguage: UiContextGroup['setLanguage']): Omit<UiContext['actions'], 'playAgain'> {
  const { app, S, applyColors } = h.core.host;
  const { saveSettings } = h.core.persistence;
  const { profileAt, applyCoopProfiles, applyProfileToPlayer1, secret, buyItem } = h.core.profiles;
  const { newGame, resumeGame, startMatch, toMainMenu, giveUp, showTournament, leaveTournament, startOrRestart } = h.match.session;
  const saveBindings = async (b: Bindings): Promise<boolean> => {
    S.bindings = b;   // the input adapters read the session table on every event
    h.menu.menu.refreshHelp();
    return (await saveSettings()).ok;
  };
  return { requestTilt: () => h.input.inputApi.tilt.request(), recalibrateTilt: () => h.input.inputApi.tilt.recalibrate(), saveSettings, saveBindings, applyColors, applyCoopProfiles, applyModeDefaults: () => { clearMatchVariant(S); h.menu.menu.applyModeDefaults(); h.match.matchDay.begin(); G.prepareBotIdentities(app, h.match.deps.generateBot); assignSkins(app, profileAt); },
    showProfile: from => h.profileScreens.profileScreen.show(from), openNewProfile: () => h.profileScreens.newProfileScreen.open(), showOwnProfile: from => h.profileScreens.ownProfileScreen.open(from), showQuests: (from, opener, tab) => h.profileScreens.questScreen.open(from, opener, tab), showSettings: () => { h.input.settingsUi.showSettings(); },
    returnFromSettings: target => { h.input.settingsUi.returnFromSettings(target); },
    openCredits: () => h.profileScreens.credits.open(), openFeedback: (from, rating) => { h.profileScreens.feedbackScreen.open(from, rating); }, openNews: id => { h.profileScreens.news.open(id); }, openLeaderboard: from => h.profileScreens.leaderboardScreen.show(from), openPlayer: id => h.profileScreens.playerScreen.open(id), openFriends: () => h.profileScreens.friendsScreen.open(), openInventory: h.routing.screenNav.openInventory, openWardrobe: h.routing.screenNav.openWardrobe, openReplays: h.routing.screenNav.openReplays, openRankedChoice: () => { h.profileScreens.rankedChoice.open(); }, openPlaytest: () => { h.profileScreens.playtestScreen.open(); }, openTeam: from => { h.profileScreens.teamScreen.open(from); }, openWatchList: () => { h.live.others(); }, focusMenuFigure: h.routing.wardrobe.focus, setPurist: h.routing.setPurist, setLanguage, buyItem, resumeGame, startMatch, toMainMenu, showTournament,
    applyProfileToPlayer1, secret, newGame, leaveTournament, newRound: startOrRestart, exitToMenu: toMainMenu, giveUp, online: h.online.onlineActions };
}
