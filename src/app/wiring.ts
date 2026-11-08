import { createMenuSceneLayout } from './menu-scene-layout';
import { fetchIceServers } from './ice-config';
import { bindReplayLinks } from './replay-links';
import { ReplayCloud } from './replay-cloud';
import { t } from '../i18n';
import { createUrlNavigation } from './url-navigation';
import { createScreenRoutes } from './screen-routes';
import { roomCodeForAddress, updateRoomAddress } from './room-url';
import { mountNavigationLeave } from '../ui/components/navigation-leave';
import type { NavigationSource } from './url-navigation';
import { ReplayPlayer } from '../game/replay-player';
import { mountReplayViewer } from '../ui/screens/replay-viewer';
import { newId } from '../profile/model';
import { mountReplays } from '../ui/screens/replays';
import { createSettingsUi } from './settings-ui';
import { createAccountNudge } from './account-nudge';
import { readHudSize } from './hud-presentation';
import { mountAppControls } from '../ui/components/app-controls';
import { createBotIdentity } from '../profile/bot-identity';
import { mountMatchStatus } from '../ui/components/match-status';
import { matchStatusView } from './match-status';
import { matchOverview } from './match-overview';
import { createAdminService } from './admin-service';
import { mountAdmin } from '../ui/screens/admin';
import { createAccountService, accountApiOrigin, takeAccountLinks } from './account-service';
import { profileChannel, type ChannelProfile } from '../net/channel-profile';
import { effectiveInputs } from '../profile/input-selection';
import { inputSelection } from './profile-service';
import * as G from '../game/session';
import type { SessionDeps } from '../game/session';
import type { EffectSinks } from '../game/effects-bridge';
import { mathRng } from '../sim/rng';
import { createGameOverHandler } from './match-end';
import { spawnParticles as fxSpawnParticles, sandSpray as fxSandSpray } from '../fx/particles';
import { burstConfetti as fxBurstConfetti } from '../fx/confetti';
import { reactToLanding, spawnGimmick } from '../fx/gimmicks';
import { cameraForScreen } from './camera-policy';
import { view, resize } from '../render/view';
import { attachViewport } from './viewport';
import { BALL_STYLES } from '../render/ball-styles';
import { isNight } from '../data/daytime';
import { createDebugApi, installDebugHook } from './debug-hook';
import { createOnlineService, signalUrlFor } from './online-service';
import { saveFile } from './download';
import { BUILD_ID } from '../config/build';
import { ICE_SERVERS } from '../config/net';
import type { PauseReason } from '../net/protocol';
import { attachInput } from '../input';
import { gameSounds } from '../audio/game-sounds';
import { $, replay } from '../ui/dom';
import { toast } from '../ui/components/toast';
import { menuEl, menuBtn, hasFine, hasCoarse, hasTilt, hasGamepadApi, deviceEnv, localInputCapabilities, type UiContext, type ProfileFrom } from '../ui/context';
import { ScreenRouter } from '../ui/router';
import { createMenuBrand } from '../ui/components/menu-brand';
import { fpsOverlayVisible } from './fps-overlay';
import { mountMainMenu } from '../ui/screens/main-menu';
import { mountModeSelect } from '../ui/screens/mode-select';
import { mountOnlineLobby } from '../ui/screens/online-lobby';
import { mountOnlineStatus, roomFromSearch } from '../ui/screens/online-status';
import { mountOnlineEnd } from '../ui/screens/online-end';
import { mountOnlineQuickBar } from '../ui/screens/online-quick-bar';
import { mountOnlinePause } from '../ui/screens/online-pause';
import { mountMatchSetup } from '../ui/screens/match-setup';
import { mountTournamentSetup } from '../ui/screens/tournament-setup';
import { mountGameOver } from '../ui/screens/game-over';
import { mountPause } from '../ui/screens/pause';
import { mountOnboarding } from '../ui/screens/onboarding';
import { mountProfile } from '../ui/screens/profile';
import { mountStats } from '../ui/screens/stats';
import { shownDaytime, visibleFeatures } from '../profile/features';
import { assignMenuSkins, assignSkins } from '../game/skins';
import { mountCredits } from '../ui/screens/credits';
import { mountNews } from '../ui/screens/news';
import { NEWS, type NewsEntry } from '../data/news';
import { mountInventory } from '../ui/screens/inventory';
import { mountShop } from '../ui/screens/shop';
import { mountSettings } from '../ui/screens/settings';
import { mountTournamentOverlay } from '../ui/screens/tournament-overlay';
import { mountTouchSticks } from '../ui/screens/touch-sticks';
import { mountControlHint } from '../ui/screens/control-hint';
import { mountTiltHud } from '../ui/screens/tilt-hud';
import {
  app, S, canvas, ctx, devs, fx, streaks, match, fxState, hud, blobs, ball,
  gimmicks, repo, buzz, twoHumans, isBot, nameOf,
  applyColors, CLOUDS, accountCloud, onAccountCloudChange,
  replayService,
} from './host';
import { createSetLanguage, installLanguageEffects } from './language';
import { applyI18n } from '../ui/i18n-dom';
import { createMenu } from './menu';
import { reportSave, saveSettings } from './persistence';
import {
  profileById, profileAt, applyCoopProfiles, applyProfileToPlayer1, secret, profileActions, buyItem, tourRecord, recordProfileGame, recordBotWatchTime, recordProfileForfeit, recordProfileAfk, refreshProfileButton, inviteToken, recordLinkJoin, rerollRandomPicks,
} from './profile-service';
import { createFrame } from './frame';
import { activeSeasons, type SeasonId } from '../data/seasons';
import { createFxRng } from './fx-rng';
import { createSceneInteraction, createWardrobeCamera } from './scene-interaction';
import { createScreenNav, createSetPurist, createTiltDenied, createInputActions, createShowTournamentUi, createRerenderVisible, createResizeHandler, createTiltPermissionHandler, releasePointerLock } from './screen-actions';

/** Was der Bootstrap vom aufgebauten Spiel braucht. */
export interface Wired {
  step(): void;
  draw(alpha?: number): void;
  menu: ReturnType<typeof createMenu>;
  tournamentSetup: ReturnType<typeof mountTournamentSetup>;
  /** `?room=CODE` in the address, if any: joins that waiting room, after the onboarding when there is no profile yet. */
  openRoomLink(): void;
  startAccount(): Promise<void>;
  refreshAccountViews(): void;
  prepareCollectionReload(): void;
  /** Whether the FPS counter may be painted on the current screen. */
  fpsVisible(): boolean;
}

/** Baut Screens, Input und Spielschleifen-Callbacks zusammen. Nur Konstruktion; Verhalten lebt in den Modulen, die hier verdrahtet werden. */
export function wire(): Wired {
  const fxRng = createFxRng();
  let calendarSeasons: readonly SeasonId[] = [];
  let seasonPin: readonly SeasonId[] | undefined;
  const seasons = () => seasonPin ?? calendarSeasons;
  const reducedMotionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const reducedMotion = () => reducedMotionQuery.matches;
  function refreshSeasons(): void {
    const date = new Date();
    calendarSeasons = activeSeasons(date.getFullYear(), date.getMonth() + 1, date.getDate());
  }
  refreshSeasons();
  const accountLinks = takeAccountLinks(location, history);
  const accountToken = accountLinks.login;
  let accountReady = false;
  let identityKey: string | undefined;
  let accountConnection = Promise.resolve();
  const accountService = createAccountService({
    origin: accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin), fetch: (...args) => fetch(...args), token: accountToken, deletionToken: accountLinks.deletion,
    deviceToken: () => accountCloud?.deviceSecret() ?? null,
    wasSignedOut: () => { try { return !!accountCloud?.repo.root().signedOut; } catch { return false; } },
    onSignedOut: async () => { await accountCloud?.signOut(); },
    beforeDelete: () => accountCloud?.prepareDeletion() ?? Promise.resolve(false),
    onCloudDeleted: async device => {
      if (!accountCloud) return false;
      if (device && device !== accountCloud.deviceSecret() && !accountCloud.repo.root().disabled) return false;
      return accountCloud.prepareDeletion();
    },
    changed: () => {
      profileScreen.renderAccount();
      adminService.syncAuth();
      mainMenu.render();
      const v = accountService.view;
      if (v.busy || v.status === 'error' || v.status === 'unavailable' || v.status === 'rate-limited') return;
      const key = v.session ? `${v.session.accountId}:${v.session.csrfToken}` : 'guest';
      if (key !== identityKey) { identityKey = key; replayService.connect(v.session); if (!replays.el.hidden) replays.render(); accountConnection = accountCloud?.connect(v.session) ?? Promise.resolve(); }
    },
  });
  const replayOrigin = accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin);
  if (replayOrigin !== null) replayService.setCloud(new ReplayCloud({ origin: replayOrigin, fetch: (...args) => fetch(...args), deviceToken: () => accountCloud?.deviceSecret() ?? null }));
  const accountNudge = createAccountNudge({
    settings: S, stats: () => S.profile ? S.stats[S.profile.id] : undefined,
    account: () => accountService.view, ready: () => accountReady, now: () => new Date(), save: () => { void saveSettings(); },
  });
  const adminService = createAdminService({
    origin: accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin), fetch: (...args) => fetch(...args),
    account: () => accountService.view, refreshAccount: () => accountService.refresh(),
    changed: () => { mainMenu.render(); adminScreen.render(); },
  });
  // Wrapper mit Host-deps (deps unten; lazy, daher Reihenfolge unkritisch)
  const newGame = () => { const started = G.newGame(app, deps); navigation?.changed(true); return started; };
  const pauseGame = (reason?: PauseReason) => { G.pauseGame(app, deps, reason); navigation?.changed(true); };
  const resumeGame = () => { G.resumeGame(app, deps); navigation?.changed(true); };
  const startOrRestart = () => { G.startOrRestart(app, deps); navigation?.changed(true); };
  const startMatch = () => { G.startMatch(app, deps); navigation?.changed(); };
  /** A match that ends by quitting (not by game over, which already drew the next pick) used the profile's Random pick: draw the next one before the menu or bracket shows it (#577). Phases that never ran a match are listed; a new phase rerolls. */
  const rerollAfterQuit = (): void => { if (S.mode !== 'bots' && !['menu', 'tourney', 'over'].includes(match.phase)) rerollRandomPicks(); };
  const toMainMenu = () => {
    rerollAfterQuit(); G.toMainMenu(app, deps);
    // A pick drawn at game over left the menu blob in the finished match's colour: show the pick the next match uses.
    if (S.profile?.colorRandom && profileAt(0) === S.profile) { applyProfileToPlayer1(); applyColors(false); }
  };
  const showTournament = () => { rerollAfterQuit(); G.showTournament(app, deps); navigation?.changed(true); };
  const leaveTournament = () => G.leaveTournament(app, deps);
  // A fixed debug seed keeps cosmetic visual fixtures reproducible without drawing from mathRng.
  const botRng = createFxRng(new URLSearchParams(location.search).get('wbdebug') === '1' ? 279 : undefined);
  const deps: SessionDeps = {
    rng: mathRng, ballStyleCount: BALL_STYLES.length, profileOf: profileAt, generateBot: () => createBotIdentity(botRng),
    replay: { meta: () => ({ id: newId(mathRng), createdAt: Date.now(), build: BUILD_ID }), save: doc => { if (!replayService.onMatchEnd(doc)) console.warn('Replay was not saved (size or storage limit)'); } },
    burstConfetti: (x, y, colors, n) => fxBurstConfetti(fxState, fxRng, fx.particles, x, y, colors, n),
    buzz, tourRecord, recordProfileGame: (winner, stats) => {
      if (S.mode === 'online') onlineService?.recordReplay();
      recordProfileGame(winner, stats);
    }, recordBotWatchTime,
    inputEnvironment: () => ({ ...(S.mode === '2p' ? localInputCapabilities() : { hasFine, hasCoarse, hasTilt, hasGamepadApi }), gamepads: deviceEnv().gamepads }),
    showInputAssignments: () => {
      inputApi.resetAll(); releasePointerLock();
      if (S.mode === 'tournament') { deps.showTournamentUi(); return; }
      menuEl.classList.remove('hidden'); menuBtn.classList.add('hidden');
      app.ui.menuMode = 'start'; router.show('m-step2'); matchSetup.render();
    },
    saveStreak: (l, st) => reportSave(repo.saveStreak(l, st)),
    openMenu: kind => menu.openMenu(kind), closeMenu: () => menu.closeMenu(), showTournamentUi: createShowTournamentUi({ closeMenu: () => menu.closeMenu(), hideMenuButton: () => menuBtn.classList.add('hidden'), releasePointerLock, showOverlay: () => tournamentOverlay.show() }),
    flashControlHint: showControlHint,
  };
  // Seiteneffekte eines Sim-Ticks (Logik: game/effects-bridge.ts); `hud` ist dasselbe Objekt, das der Renderer liest
  const sinks: EffectSinks = {
    hud, faces: S.faces, mode: () => S.mode, rand: () => fxRng.next(), blobColor: i => blobs[i].color, nameOf,
    ...gameSounds, buzz,
    pointSound: () => gameSounds.pointSound(S.pointSound), matchEndSound: () => gameSounds.matchEndSound(S.pointSound),   // Stil gerätweit aus den Einstellungen
    spawnParticles: (x, y, color, n) => fxSpawnParticles(fxState, fxRng, fx.particles, x, y, color, n),
    sandSpray: (x, n, big) => fxSandSpray(fxState, fxRng, fx.particles, x, n, big),
    landNear: x => reactToLanding(fxState, fxRng, fx.particles, x),
    onOnlineForfeit: winner => { recordProfileForfeit(winner); releasePointerLock(); },
    onOnlineAfk: outcome => { void recordProfileAfk(outcome); releasePointerLock(); },
    onGameOver: createGameOverHandler({ finish: winner => G.gameOver(app, winner, app.session.match.stats, deps), mode: () => S.mode, rerollPicks: () => { rerollRandomPicks(['ball', 'color'], { matchOver: true }); }, releasePointerLock }),
    onNextSet: () => { refreshSeasons(); G.pickSetDaytime(app, mathRng); },
    onMatchRestarted: () => G.onMatchRestarted(app, deps),
    onTournamentDue: () => showTournament(),
  };

  // Test-Hook für visuelle Szenarien (nur mit ?wbdebug=1)
  let buildOverride: string | null = null;
  let netFixture: 'flight' | 'set-break' | null = null;
  let netProfile: ChannelProfile = { delayMs: 0, stallMs: 0, every: 0 };
  installDebugHook(location.search, createDebugApi(S, id => { buildOverride = id; }, (type, x) => {
    // Debug fixtures preserve their explicitly controlled legacy RNG; runtime spawning uses fxRng.
    spawnGimmick(fxState, mathRng, { fx, view, night: isNight(shownDaytime(S.daytime, visibleFeatures(S))), seasons: seasons(), reducedMotion: reducedMotion() }, type);
    if (x !== undefined) fxState.gimmicks[fxState.gimmicks.length - 1]!.x = x;
  }, () => onlineService?.dropLink(), () => onlineService?.exportLog(), profile => { netProfile = { ...profile }; }, fixture => { netFixture = fixture; }, { view, paint: () => frame.draw(), scene: () => frame.buildScene() }, id => { seasonPin = id === null ? [] : [id]; }), window);

  /** Online flow: the service is built on first use, because it needs `menu` and `controlHint`, which mount after the UI context. */
  let onlineService: ReturnType<typeof createOnlineService> | null = null;
  function onlineActions(): UiContext['actions']['online'] {
    const svc = () => onlineService ??= createOnlineService({
      profileChannel: new URLSearchParams(location.search).get('wbdebug') === '1' ? channel => profileChannel(channel, {
        now: () => performance.now(), profile: () => netProfile,
        schedule: (ms, fn) => { const timer = setTimeout(fn, ms); return () => clearTimeout(timer); },
      }) : undefined,
      app,
      // The engine app harness owns only signaling, with no API at the page origin; keep its ICE list explicitly STUN-only.
      iceServers: new URLSearchParams(location.search).get('wbdebug') === '1' && new URLSearchParams(location.search).has('wbsignal')
        ? ICE_SERVERS : () => fetchIceServers({ fetch: (...args) => globalThis.fetch(...args), origin: '/api' }, ICE_SERVERS),
      rng: mathRng, ballStyleCount: BALL_STYLES.length, now: () => performance.now(),
      // Tests start their own signaling server on another port; a page link must never redirect the signaling.
      signalUrl: (new URLSearchParams(location.search).get('wbdebug') === '1' && new URLSearchParams(location.search).get('wbsignal')) || signalUrlFor(location),
      build: () => buildOverride ?? BUILD_ID, replay: deps.replay,
      openMatch: () => {
        if (netFixture === 'flight') { S.match.phase = 'play'; Object.assign(S.match.ball, { x: 350, y: 100, vx: 2, vy: -2 }); }
        if (netFixture === 'set-break') {
          S.match.phase = 'play'; S.match.score = [G.effTarget(app) - 1, 0];
          Object.assign(S.match.ball, { x: 500, y: 599, vx: 0, vy: 5 });
        }
        if (settingsUi.matchStarted()) return;
        menu.closeMenu(); showControlHint(true); navigation?.changed(true); },
      changed: () => {
        if (!onlineStatus.el.hidden) onlineStatus.render();
        // Let an explicit lobby action publish its destination before automatic room/status replacement.
        queueMicrotask(() => queueMicrotask(() => { syncRoomAddress(); navigation?.changed(true); }));
      },
      download: saveFile,
      startBot: () => { S.mode = 'bot'; menu.applyModeDefaults(); startMatch(); },   // nothing saved: a bot match for the wait, not a new default
      notify: text => toast(text),
      invite: { token: inviteToken, guestId: () => S.profile?.id ?? null, record: recordLinkJoin },
    });
    return { endPause: () => svc().endPause(), host: r => svc().host(r), join: (c, v) => { const viaLink = v || offeredRoom === c; offeredRoom = null; svc().join(c, viaLink); }, quick: () => svc().quick(), start: () => svc().start(), rematch: () => svc().rematch(), playBotWhileWaiting: () => svc().playBotWhileWaiting(), leave: () => svc().leave() };
  }

  let updateSettingsUi = (): void => {};
  let menuBrand: ReturnType<typeof createMenuBrand> | undefined;
  let navigation: ReturnType<typeof createUrlNavigation> | undefined;
  let replayLinks: ReturnType<typeof bindReplayLinks> | undefined;
  const router = new ScreenRouter();
  router.onShow = id => {
    if (navigation && id === 'm-step1' && !S.profile) { menu.openMenu('start'); return; }
    if (!navigation?.applying) replayLinks?.cancel();
    if (id !== 'm-replay-viewer' && S.replayPlayer) { S.replayPlayer.dispose(); S.replayPlayer = null; }
    if (id === 'm-step2') assignSkins(app, profileAt);
    menuBrand?.show(id);
    cameraForScreen(S.camera, id);
    updateSettingsUi();
    menu.syncButton();   // the X names what it does on the screen now visible
    navigation?.schedule();
    document.getElementById(id)?.classList.remove('fly-quick');   // nur replay(el, true) direkt nach show setzt die kurze Rückkehr
  };
  const menuSceneLayout = createMenuSceneLayout(canvas, () => { if (router.visible() === 'm-inventory') wardrobe.reorient(); });
  const wardrobe = createWardrobeCamera({ camera: S.camera, layout: menuSceneLayout.wardrobe, blobX: () => blobs[0].x, isPortrait: () => innerHeight > innerWidth, isCompact: () => matchMedia('(max-width:1000px)').matches, reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches });
  const scene = createSceneInteraction({ view, fx, fxState, rng: fxRng, session: S, match, blobs, gimmicks, clouds: CLOUDS, menuOpen: () => menu.menuOpen(), secret,
    menuBallAt: () => match.phase === 'menu' && router.visible() === 'm-step1' ? menuSceneLayout.ball('m-step1', blobs[0].x) : undefined, rerollPicks: rerollRandomPicks });
  const nav = createScreenNav({ router, mainMenu: { render: () => mainMenu.render() }, shop: { open: () => shop.open() }, inventory: { show: () => inventory.show() }, replays: { open: () => replays.open() }, features: () => visibleFeatures(S), setMenuTitle: t => { $('m-title').textContent = t; } });
  const setPurist = createSetPurist({
    session: S, menuPhase: () => match.phase === 'menu', saveSettings,
    assignMenuSkins: p => assignMenuSkins(app, p), assignSkins: () => assignSkins(app, profileAt),
    refreshProfileButton, renderMainMenu: () => mainMenu.render(),
  });
  const tourHidden = () => $('tour').classList.contains('hidden');
  const rerenderDevicePanels = createRerenderVisible({ panels: [{ get el() { return settingsScreen.el; }, render: () => settingsScreen.render() }, { get el() { return matchSetup.el; }, render: () => matchSetup.render() }, { get el() { return onboarding.el; }, render: () => onboarding.render() }, { get el() { return tournamentSetup.el; }, render: () => tournamentSetup.render() }], tourHidden, renderTournament: () => tournamentOverlay.render() });
  // Sprachwechsel: jeder sichtbare Screen zeichnet seine datengebauten Texte neu (feste Texte setzt `applyI18n`)
  addEventListener('gamepadconnected', rerenderDevicePanels);
  addEventListener('gamepaddisconnected', rerenderDevicePanels);
  for (const query of ['(any-pointer:fine)', '(any-pointer:coarse)']) {
    matchMedia(query).addEventListener('change', () => { if (S.mode === '2p') rerenderDevicePanels(); });
  }
  const rerenderAllVisible = createRerenderVisible({
    panels: [
      { get el() { return onboarding.el; }, render: () => onboarding.render() }, { get el() { return profileScreen.el; }, render: () => profileScreen.render() },
      { get el() { return statsScreen.el; }, render: () => statsScreen.render() },
      { get el() { return adminScreen.el; }, render: () => adminScreen.render() },
      { get el() { return credits.el; }, render: () => credits.render() }, { get el() { return news.el; }, render: () => news.render() }, { get el() { return inventory.el; }, render: () => inventory.render() },
      { get el() { return replayViewer.el; }, render: () => replayViewer.render() },
      { get el() { return replays.el; }, render: () => replays.render() }, { get el() { return shop.el; }, render: () => shop.render() }, { get el() { return settingsScreen.el; }, render: () => settingsScreen.render() },
    ],
    tourHidden, renderTournament: () => tournamentOverlay.render(),
  });
  const tiltDenied = createTiltDenied({
    uiState: app.ui, devs, tourPlayers: () => S.tour.players, profile: () => null, setProfileDevice: () => {},
    demoteOnboardingTilt: () => onboarding.demoteTilt(), refreshHelp: () => menu.refreshHelp(),
    rerenderVisible: rerenderDevicePanels,
    toast: text => toast(text),
  });

  // Die UI liest und schreibt das Session-Objekt direkt (Typ: SessionView); abgeleitete Werte über `query`
  let replayLoading = false;
  const setLanguage = createSetLanguage({ session: S, saveSettings, onAccepted: () => navigation?.replaceLanguage() });
  const uiCtx: UiContext = {
    router, deviceEnv, accountNudge, replays: { share: id => replayService.share(id), refresh: () => replayService.refresh(), source: () => replayService.source(), signedIn: () => replayService.signedIn(), list: () => replayService.list(), verify: d => replayService.verify(d), remove: id => replayService.remove(id), refused: () => replayService.refused, open: doc => { if (replayService.verify(doc) === 'ok') void openReplay(doc); } },
    replayViewer: {
      get view() { const p = S.replayPlayer; return { tick: p?.tick ?? 0, length: p?.length ?? 0, playing: p?.playing ?? false, loading: replayLoading, doc: p?.doc ?? null }; },
      toggle: () => { const p = S.replayPlayer; if (p?.playing) p.pause(); else p?.play(); },
      pause: () => S.replayPlayer?.pause(), seek: tick => S.replayPlayer?.seek(tick), step: n => S.replayPlayer?.step(n),
      close: () => { S.replayPlayer?.dispose(); S.replayPlayer = null; replayLoading = false; },
    },
    get hasFine() { return S.mode === '2p' ? localInputCapabilities().hasFine : hasFine; },
    get hasCoarse() { return S.mode === '2p' ? localInputCapabilities().hasCoarse : hasCoarse; },
    get hasTilt() { return S.mode === '2p' ? localInputCapabilities().hasTilt : hasTilt; },
    hasGamepadApi,
    admin: { view: adminService.view, refresh: () => adminService.refresh(), open: () => adminScreen.show() },
    account: {
      view: accountService.view,
      actions: { ...accountService, refresh: async () => {
        await accountService.refresh(); await accountConnection;
        if (accountService.view.session && accountCloud?.view.status === 'signed-out') await accountCloud.connect(accountService.view.session);
      }, requestLink: async email => { await accountCloud?.hold(); await accountService.requestLink(email); } },
      saves: accountCloud ? { view: accountCloud.view, actions: { ...accountCloud, playAsGuest: async () => {
        if (accountService.view.session) { await accountService.logout(); await accountConnection; if (accountService.view.session) return; }
        accountService.discardToken(); await accountCloud?.playAsGuest();
      } } } : undefined,
      open: () => { profileScreen.show('step1', 'account'); void accountCloud?.refresh(); },
    },
    screens: {
      get onboarding() { return onboarding; },
      get mainMenu() { return mainMenu; },
      get matchSetup() { return matchSetup; },
      get tournamentSetup() { return tournamentSetup; },
      get gameOver() { return gameOver; },
      get shop() { return shop; },
      get modeSelect() { return modeSelect; },
      get onlineLobby() { return onlineLobby; },
      get onlineStatus() { return onlineStatus; },
    },
    session: S,
    query: {
      get matchOverview() { return matchOverview(app); },
      inputSelection,
      get phase() { return S.match.phase; }, get menuMode() { return app.ui.menuMode; }, get features() { return visibleFeatures(S); },
      get tiltDenied() { return app.ui.tiltDenied; }, get tiltReady() { return hasTilt && inputApi.tilt.permission() === 'granted'; }, get online() { return S.online; }, twoHumans, profileById, profileAt, blobColor: i => blobs[i].color, botName: nameOf,
    },
    actions: { requestTilt: () => inputApi.tilt.request(), recalibrateTilt: () => inputApi.tilt.recalibrate(), saveSettings, applyColors, applyCoopProfiles, applyModeDefaults: () => { menu.applyModeDefaults(); G.prepareBotIdentities(app, deps.generateBot); assignSkins(app, profileAt); },
      showProfile: (from: ProfileFrom) => profileScreen.show(from), showStats: (from, tab) => statsScreen.show(from, tab), showSettings: () => { settingsUi.showSettings(); },
      returnFromSettings: target => { settingsUi.returnFromSettings(target); },
      openCredits: () => credits.open(), openNews: id => { news.open(id); }, openShop: nav.openShop, openInventory: nav.openInventory, openReplays: nav.openReplays, focusMenuFigure: wardrobe.focus, setPurist, setLanguage, buyItem, resumeGame, startMatch, toMainMenu, showTournament,
      applyProfileToPlayer1, secret, newGame, leaveTournament, newRound: startOrRestart, exitToMenu: toMainMenu, online: onlineActions() },
    profileActions,
  };
  const matchStatus = mountMatchStatus(canvas(), () => matchStatusView(app));
  // Touch-Sticks vor attachInput einhängen (der Input holt #stick/#stick2 per id)
  mountTouchSticks();
  // Menü-Screens einhängen (DOM-Reihenfolge wie im alten index.html: vor #cardwrap)
  const mainMenu = mountMainMenu(menuEl, uiCtx);
  if (window.__wbDebug) window.__wbDebug.addNews = entry => { (NEWS as NewsEntry[]).push(entry); mainMenu.render(); };
  menuBrand = createMenuBrand($('m-brand'), menuEl);
  const modeSelect = mountModeSelect(menuEl, uiCtx);
  const matchSetup = mountMatchSetup(menuEl, uiCtx);
  const onlineLobby = mountOnlineLobby(menuEl, uiCtx);
  const onlineStatus = mountOnlineStatus(menuEl, uiCtx);
  const tournamentSetup = mountTournamentSetup(menuEl, uiCtx);
  const pauseMenu = mountPause(menuEl, uiCtx);
  // Karten-Screens in #cardwrap (bleibt samt .ptitle in index.html), dann die Body-Geschwister nach #menu: #stick, #stick2, #tour, #version, #toast, #ctrlhint, #help
  const cardwrap = $('cardwrap');
  const onboarding = mountOnboarding(cardwrap, uiCtx);
  const profileScreen = mountProfile(cardwrap, uiCtx, () => closePlayer());
  const statsScreen = mountStats(cardwrap, uiCtx, from => {
    if (from === 'profile') profileScreen.reopen('settings');
    else { router.show('m-step1'); mainMenu.render(); replay($('m-step1'), true); }
  });
  const credits = mountCredits(cardwrap, uiCtx);
  const news = mountNews(cardwrap, uiCtx);
  news.onChange = () => navigation?.schedule();
  const inventory = mountInventory(cardwrap, uiCtx);
  const replays = mountReplays(cardwrap, uiCtx);
  const replayViewer = mountReplayViewer(menuEl, uiCtx);
  async function openReplay(doc: import('../storage/replay-codec').ReplayDoc): Promise<void> {
    const player = new ReplayPlayer(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    S.replayPlayer = player; replayLoading = true;
    router.show('m-replay-viewer');
    // load() decodes and initializes before its first yield; draw never sees an empty match.
    const loading = player.load(doc);
    replayViewer.render();
    try {
      await loading;
      if (S.replayPlayer === player) player.play();
    } catch {
      if (S.replayPlayer === player) { S.replayPlayer = null; replays.open(); toast(t('screens.replayViewer.failed')); }
    } finally {
      if (S.replayPlayer === player) { replayLoading = false; replayViewer.render(); }
    }
  }
  const settingsScreen = mountSettings(cardwrap, uiCtx);
  const adminScreen = mountAdmin(cardwrap, uiCtx, () => { mainMenu.render(); router.show('m-step1'); });
  onAccountCloudChange(() => {
    profileScreen.renderAccount();
    if (accountCloud?.view.status === 'signed-out' && accountService.view.session) void accountService.refresh();
  });
  const shop = mountShop(cardwrap, uiCtx);
  const tournamentOverlay = mountTournamentOverlay(uiCtx);
  const controlHint = mountControlHint();
  /** Sets the touch layout from the current settings and flashes the hint; shared by the session and online start paths. */
  function showControlHint(humans: boolean) { controlHint.setSelectedDevice(!twoHumans() && devs[0] !== 'auto' ? devs[0] : null); controlHint.setTouchJump(S.touchJump); controlHint.setTouchLayout(S.touchFixed && !twoHumans()); controlHint.flash(humans); }
  const tiltHud = mountTiltHud(() => { void inputApi.tilt.request(); });
  const gameOver = mountGameOver(uiCtx);
  const onlineEnd = mountOnlineEnd(uiCtx);
  const quickBar = mountOnlineQuickBar(uiCtx);
  const onlinePause = mountOnlinePause(uiCtx);
  const appControls = mountAppControls(document.body, uiCtx);
  applyI18n(document);   // feste Texte der Screens und von index.html in der Startsprache
  // Menü-Karten, zu denen man ohne eigenes render() zurückkehrt (Zurück aus Einstellungen/Profil): auch versteckt neu zeichnen
  const rerenderMenuCards = (): void => { for (const h of [mainMenu, modeSelect, pauseMenu, matchSetup, tournamentSetup, onlineLobby, onlineStatus]) h.render(); };
  installLanguageEffects({ rerenderVisible: () => { matchStatus.render(); rerenderMenuCards(); rerenderAllVisible(); if (match.phase === 'over') gameOver.render(); menu.refreshHelp(); } });
  // Registrierungs-Reihenfolge = Vorrang von router.visible(): #tour (CSS-Klasse) zuerst, dann die Panels (hidden-Attribut)
  router.register(tournamentOverlay.def, tournamentOverlay.host);
  for (const s of [onboarding, profileScreen, statsScreen, settingsScreen, adminScreen, credits, news, shop, inventory, replays, replayViewer]) router.register(s.def, s.el);
  for (const s of [tournamentSetup, matchSetup, onlineStatus, onlineLobby, pauseMenu, modeSelect, mainMenu]) router.register(s.def, s.el);
  const menu = createMenu({
    router,
    screens: () => ({ onboarding, mainMenu, pauseMenu, profile: profileScreen, tournamentSetup, settings: settingsScreen, matchSetup, onlineLobby }),
    resumeGame, pauseGame, releasePointerLock, resetInput: () => inputApi.resetAll(),
    tiltDenied: () => inputApi.tilt.permission() === 'denied',
  });
  const inputActions = createInputActions({ menu: { menuOpen: () => menu.menuOpen(), menuBack: () => menu.menuBack(), kbRefocus: () => menu.kbRefocus() }, state: () => ({ mode: S.mode, phase: match.phase }), toMainMenu, pauseGame });
  const inputApi = attachInput({
    env: { devs, isBot, twoHumans, localCoop: () => S.mode === '2p', selection: () => effectiveInputs(inputSelection(), { hasFine, hasCoarse, hasTilt, hasGamepadApi }, app.ui.tiltDenied) },
    touchJump: () => S.touchJump,
    touchLayout: () => ({ fixed: S.touchFixed, autoHide: S.touchAutoHide }),
    tiltSensitivity: () => S.tiltSensitivity,
    canvas: canvas(),
    menuOpen: menu.menuOpen,
    tourHidden: () => $('tour').classList.contains('hidden'),
    phase: () => match.phase,
    mode: () => S.mode,
    blobX: i => blobs[i].x,
    startOrRestart,
    escape: inputActions.escape,
    menuKey: menu.menuKey,
    pauseGame,
    autoPause: inputActions.autoPause,
    gamepadActive: a => controlHint.setGamepad(a),
    tiltPermission: state => { if (state === 'granted') app.ui.tiltDenied = false; createTiltPermissionHandler(tiltDenied)(state); },
    sceneClick: scene.sceneClick,
    sceneFxAt: scene.sceneFxAt,
    menuSceneClick: scene.menuSceneClick,
  });
  const settingsUi = createSettingsUi({
    app, router, menu, menuEl, menuButton: menuBtn, settings: settingsScreen, mainMenu,
    onlineStatus, tournament: tournamentOverlay, onlinePause, controls: appControls, pauseGame,
    releaseInputs: () => { releasePointerLock(); inputApi.resetAll(); },
  });
  updateSettingsUi = settingsUi.update;
  updateSettingsUi();
  const frame = createFrame({
    seasons, reducedMotion,
    hudObstruction: appControls.bounds, hudSize: readHudSize,
    fxRng,
    renderMatchStatus: () => matchStatus.render(),
    renderReplayViewer: () => { if (!replayViewer.el.hidden) replayViewer.render(); },
    onboardingColor: () => onboarding.previewColor, menuColorPreview: () => inventory.previewColor,
    menuBallPreview: () => inventory.previewBall, menuBallPlacement: menuSceneLayout.ball,
    app, visibleScreen: () => router.visible(), input: inputApi, sinks, renderGameOver: () => gameOver.render(), renderOnlineOverlays: () => { settingsUi.syncLifecycle(); menu.syncButton(); onlineEnd.render(); onlinePause.render(); quickBar.render(); updateSettingsUi(); }, ctx: ctx(),
    // Pro Tick: Neigungs-Knöpfe und Hinweis-Variante nachführen (idempotent, schreibt nur bei Änderung)
    syncTiltUi() {
      const wanted = inputApi.tilt.wanted();
      controlHint.setTilt(wanted);
      tiltHud.update(wanted && !menu.menuOpen(), inputApi.tilt.permission() === 'needed');
    },
  });
  attachViewport(createResizeHandler({ resizeCanvas: () => { resize(canvas()); menuSceneLayout.invalidate(); }, visibleScreen: () => router.visible(), reorientWardrobe: wardrobe.reorient }));
  const routes = createScreenRoutes({
    session: S, router, menu, profile: profileScreen, stats: statsScreen, settings: settingsScreen, settingsUi,
    selectMode: mode => modeSelect.select(mode, false),
    render: id => {
      const screens = [mainMenu, modeSelect, matchSetup, tournamentSetup, onlineLobby, onlineStatus, credits, replayViewer, tournamentOverlay];
      screens.find(screen => screen.def.id === id)?.render();
      if (id === 'm-step1') $('m-title').textContent = 'Wobble Beach';
    },
    replayScreen: (id, returning) => replay($(id), returning),
    openInventory: nav.openInventory, openReplays: nav.openReplays,
    openAdmin: () => adminScreen.show(),
    accountEnabled: () => accountService.view.enabled, adminAllowed: () => adminService.view.allowed,
    closeSettings: () => $('m-settings-back').click(),
    closeReplay: () => $('replay-close').click(), clearInventory: () => $('inv-back').click(),
    notice: text => toast(text), pause: () => pauseGame('menu'),
    entryIdentity: () => history.state?.wbNav?.identity,
    news: { current: () => news.current(), open: id => { news.open(id); } },
  });
  type PendingDestination = { url: string; source: NavigationSource; returnToOrigin?: boolean };
  let pendingDestination: PendingDestination | null = null;
  let offeredRoom: string | null = null;
  let pendingAdmin: string | null = null;
  let discardRoomOnBack = false;
  let pendingSharedReplay: import('../storage/replay-codec').ReplayDoc | null = null;
  let resumedSource: NavigationSource | null = null;
  let initialLinks = accountLinks;
  const confirmLeave = mountNavigationLeave(document.body);
  function syncRoomAddress(): void {
    const pendingCode = pendingDestination ? roomFromSearch(new URL(pendingDestination.url).search) : offeredRoom;
    updateRoomAddress(location, history, roomCodeForAddress(S.online.conn) ?? pendingCode);
  }
  function resumeDestination(): boolean {
    if (!pendingDestination) return false;
    if (!S.profile) {
      if (replayLinks?.()) { pendingDestination = null; return true; }
      menu.openMenu('start'); navigation?.changed(true); return true;
    }
    const pending = pendingDestination;
    pendingDestination = null; resumedSource = pending.source;
    history.replaceState(history.state, '', pending.url);
    navigation?.resume();
    return true;
  }
  /** Close rules shared by both profile tabs: a deferred link destination, onboarding, Settings, then the profile's opener. */
  function closePlayer(): void {
    if (pendingDestination) { profileScreen.leave(); resumeDestination(); return; }
    if (!S.profile) { profileScreen.leave(); router.show('m-onboard'); onboarding.render(); return; }
    if (settingsScreen.target() || S.match.phase !== 'menu') { profileScreen.leave(); settingsUi.backFromPlayer(); return; }
    profileScreen.close();
  }
  function beforeIntake(url: URL, source: NavigationSource): boolean {
    if (discardRoomOnBack) { discardRoomOnBack = false; updateRoomAddress(location, history, null); }
    const incoming = takeAccountLinks(location, history);
    const links = source === 'initial' ? initialLinks : incoming;
    initialLinks = { login: null, deletion: null };
    url.href = location.href;
    if ((links.login || links.deletion) && accountService.view.enabled) {
      confirmLeave.cancel(); pendingSharedReplay = null;
      replayLinks?.cancel(); replayLinks?.capture(); url.href = location.href;
      // Retain only the sanitized destination; credentials remain inside AccountService.
      const next = new URL(url);
      // A hash-only email link retains the current connection's room query.
      // That code describes its origin; a different code remains an invitation.
      const code = roomFromSearch(next.search);
      const invitation = code !== null && code !== roomCodeForAddress(S.online.conn);
      const returnToOrigin = source === 'history' && !next.hash.startsWith('#/') && !invitation;
      if (!next.hash.startsWith('#/')) next.hash = invitation ? '/play/online' : source === 'initial' ? '' : routes.route();
      pendingDestination ??= { url: next.href, source, returnToOrigin };
      void accountCloud?.hold();
      if (incoming.login) accountService.receiveToken(incoming.login);
      if (incoming.deletion) accountService.receiveDeletionToken(incoming.deletion);
      if (!['menu', 'tourney'].includes(S.match.phase)) settingsUi.showSettings();
      menu.showContainer();
      // An open profile keeps its opener; the Konto tab reads the session either way.
      if (router.visible() === 'm-profile') profileScreen.reopen('account'); else profileScreen.show('step1', 'account');
      return false;
    }
    if ((source === 'initial' && replayLinks?.()) || replayLinks?.intake()) { confirmLeave.cancel(); return false; }
    if (pendingSharedReplay && url.hash === '#/replays/view') return true;
    if (url.hash === '#/admin' && !roomFromSearch(url.search) && !accountReady && accountService.view.enabled) {
      pendingAdmin = url.href; return false;
    }
    // Without a profile every destination, the Konto tab included, waits for the onboarding.
    if (!S.profile && url.hash !== '#/onboarding') pendingDestination = { url: url.href, source };
    return true;
  }
  function applyDestination(url: URL, intakeSource: NavigationSource): void {
    replayLinks?.cancel(true);
    if (pendingSharedReplay && url.hash === '#/replays/view') {
      const doc = pendingSharedReplay; pendingSharedReplay = null;
      offeredRoom = null; pendingDestination = null; onlineService?.leave();
      updateRoomAddress(location, history, null); toMainMenu(); void openReplay(doc); return;
    }
    pendingSharedReplay = null;
    const source = resumedSource ?? intakeSource;
    resumedSource = null;
    if (!S.profile) { routes.apply(url, source); return; }
    const code = roomFromSearch(url.search), conn = S.online.conn;
    const sameRoom = !!code && code === conn.code && conn.phase !== 'idle' && conn.phase !== 'failed' && !conn.quick;
    if (code && source === 'initial' && !sameRoom) {
      offeredRoom = null;
      router.show('m-online-status'); uiCtx.actions.online.join(code, true);
      onlineStatus.render(); replay($('m-online-status'));
      return;
    }
    const path = url.hash.replace(/^#/, '');
    // Leaving a pre-match room closes its connection; Settings retains the room origin.
    if (conn.phase !== 'idle' && !S.online.runner && !['/settings', '/account', '/profile/account', '/play/online/status'].includes(path) && !(sameRoom && (path === '/play/online' || !path))) {
      offeredRoom = null; uiCtx.actions.online.leave();
    }
    if (code && !sameRoom && (!path || /^\/(play\/online|match\/online)(?:\/|$)/.test(path))) {
      offeredRoom = code;
      const lobby = new URL(url); lobby.hash = '/play/online'; routes.apply(lobby, source);
      ($('ol-code') as HTMLInputElement).value = code; onlineLobby.render();
      return;
    }
    if (code && !sameRoom) updateRoomAddress(location, history, null);
    if (sameRoom && (path === '/play/online' || !path)) {
      const status = new URL(url); status.hash = '/play/online/status'; routes.apply(status, source); return;
    }
    if (url.searchParams.has('room') && !code) {
      updateRoomAddress(location, history, null);
      const lobby = new URL(url); lobby.hash = '/play/online'; routes.apply(lobby, source);
      toast(t('screens.navigation.unavailable')); return;
    }
    routes.apply(url, source);
    if (!code && offeredRoom) offeredRoom = null;
  }
  navigation = createUrlNavigation({
    location, history, language: lang => setLanguage.applyFromUrl(lang),
    route: () => pendingAdmin ? '/admin' : routes.route(), apply: applyDestination, beforeIntake, identity: () => S.matchIdentity,
    requiresLeave: routes.requiresLeave, pause: () => pauseGame('menu'),
    confirmLeave: resolve => confirmLeave(leave => { if (!leave) pendingSharedReplay = null; resolve(leave); }),
    leave: () => { pendingDestination = null; offeredRoom = null; uiCtx.actions.online.leave(); toMainMenu(); },
  });
  profileScreen.onTabChange = () => navigation?.schedule();
  statsScreen.onTabChange = () => navigation?.schedule();
  addEventListener('popstate', () => navigation?.intake());
  addEventListener('hashchange', () => navigation?.intake());
  const backButtons = '#m-settings-back, #m-sub-back, #m-back, #t-back, #ol-back, #os-back, #pf-back, #st-back, #m-credits-back, #m-news-back, #inv-back, #m-replays-back, #replay-close, #admin-back';
  document.addEventListener('click', event => {
    const button = (event.target as Element).closest?.(backButtons) as HTMLElement | null;
    if (!button || navigation?.applying) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (button.id === 'pf-back' && pendingDestination) {
      // A consumed same-tab token added an entry over the existing origin.
      // Return through that entry instead of replacing the Konto tab with a duplicate Settings URL.
      if (pendingDestination.returnToOrigin) { pendingDestination = null; navigation?.back(() => closePlayer()); }
      else closePlayer();
      return;
    }
    if (button.id === 'os-back') { offeredRoom = null; pendingDestination = null; discardRoomOnBack = true; uiCtx.actions.online.leave(); updateRoomAddress(location, history, null); }
    // Stats opened from the profile return to its entry instead of a sibling chip.
    const parent = button.id === 'st-back' && statsScreen.from() === 'profile' ? '/profile' : button.id === 'm-news-back' ? '' : undefined;   // news Close returns to the home entry, not to the previous article
    navigation?.back(() => { discardRoomOnBack = false; button.click(); }, parent);
  }, true);
  // A user destination chosen while authorization resolves supersedes the pending Admin entry.
  document.addEventListener('pointerdown', () => { pendingAdmin = null; }, true);
  document.addEventListener('keydown', () => { pendingAdmin = null; }, true);
  $('ol-code').addEventListener('input', () => { offeredRoom = null; });
  $('ob-go').addEventListener('click', () => { if (S.profile) resumeDestination(); });

  replayLinks = bindReplayLinks({
    page: location, history, openShared: token => replayService.openShared(token),
    prepare: () => { const destination = new URL(location.href); destination.hash = '/replays/view'; if (routes.requiresLeave(destination)) pauseGame('menu'); },
    open: doc => {
      // The verified payload stays in memory; the usual history transaction guards a live departure.
      pendingSharedReplay = doc;
      const destination = new URL(location.href); destination.hash = '/replays/view';
      history.replaceState(history.state, '', destination); navigation?.intake();
    },
    router: { show: () => {
      const destination = new URL(location.href); destination.hash = '/replays/view';
      if (routes.requiresLeave(destination)) menu.openMenu('pause');
      else if (S.online.conn.phase !== 'idle' && !S.online.runner) { menu.showContainer(); router.show('m-online-status'); onlineStatus.render(); }
      else menu.openMenu('start');
    } },
    notify: key => toast(t(key)),
  });
  const openRoomLink = (): void => { navigation?.start(); };
  const startAccount = async (): Promise<void> => {
    if (accountService.view.pendingConfirmation || accountService.view.pendingDeletion) await accountCloud?.hold();
    await accountService.refresh();
    if (accountService.view.status === 'error' || accountService.view.status === 'unavailable' || accountService.view.status === 'rate-limited' || accountService.view.status === 'cloud-deleted') await accountCloud?.hold();
    await accountConnection;
    accountReady = true; mainMenu.render();
    if (pendingAdmin) { const url = pendingAdmin; pendingAdmin = null; history.replaceState(history.state, '', url); navigation?.resume(); }
  };
  const refreshAccountViews = (): void => { rerenderMenuCards(); rerenderAllVisible(); };
  const prepareCollectionReload = (): void => {
    // Explicit collection choices keep their established return home; a deferred link wins.
    const url = new URL(pendingDestination?.url ?? location.href);
    if (!pendingDestination && router.visible() === 'm-profile' && profileScreen.tab() === 'account') url.hash = '';
    history.replaceState(history.state, '', url);
  };
  return { ...frame, menu, tournamentSetup, openRoomLink, startAccount, refreshAccountViews, prepareCollectionReload, fpsVisible: () => fpsOverlayVisible(menu.menuOpen(), router.visible()) };
}
