import { teamPad } from '../team-load';
import { pointerBlobX, teamMatch } from '../../game/team-match';
import { ownBodyK } from '../../config/rules';
import { ruleInputs } from '../../game/session';
import { matchLiveness } from '../../game/match-liveness';
import { createFrame } from '../frame';
import { gameView } from '../game-view-load';
import { createSettingsUi } from '../settings-ui';
import { attachViewport } from '../viewport';
import { attachZoomLock } from '../zoom-lock';
import { sceneryFrom } from '../../fx/scenery-plan';
import { createInputActions, createResizeHandler, createTiltPermissionHandler, releasePointerLock } from '../screen-actions';
import { attachInput } from '../../input';
import { localStorageKv } from '../../storage/local-storage-repository';
import { createTouchLayoutStore } from '../../storage/touch-layout-codec';
import { usesSource } from '../../input/devices';
import { visibleFeatures } from '../../profile/features';
import { createReactionController } from '../reaction-controller';
import { createFxRng } from '../fx-rng';
import { mountReactionWheel } from '../../ui/components/reaction-wheel';
import { skipAwardAnimations } from '../../ui/components/award-presenter';
import { resize, view } from '../../render/view';
import { menuBtn, menuEl } from '../../ui/device';
import type { MatchGroup } from './match';
import type { MenuGroup } from './menu';
import type { RoutingGroup } from './routing';
import type { OnlineGroup } from './online';
import { matchViewers } from '../online-link';
import type { MenuScreens, ProfileScreens, MatchScreens } from './screens';
import type { AppCore } from '../core';

export interface InputGroup {
  inputApi: ReturnType<typeof attachInput>;
  settingsUi: ReturnType<typeof createSettingsUi>;
  frame: ReturnType<typeof createFrame>;
}

interface InputInputs {
  core: AppCore;
  online: Pick<OnlineGroup, 'online'>;
  match: Pick<MatchGroup, 'session' | 'seasons' | 'reducedMotion' | 'debug' | 'fxRng' | 'fxSeed' | 'sinks' | 'deps'>;
  menu: Pick<MenuGroup, 'menu'>;
  routing: Pick<RoutingGroup, 'tiltDenied' | 'attract' | 'scene' | 'router' | 'home' | 'screenHandles' | 'updateSettingsUiSlot' | 'menuSceneLayout' | 'wardrobe' | 'homeCamera' | 'screenCamera' | 'sceneryView'>;
  menuScreens: Pick<MenuScreens, 'mainMenu' | 'onlineStatus' | 'matchStatus' | 'matchSetup' | 'pauseMenu'>;
  profileScreens: Pick<ProfileScreens, 'settingsScreen' | 'lazy' | 'replayViewer' | 'watchView' | 'zoomBar' | 'onboarding' | 'inventory'>;
  /** Player input that supersedes a held session-gated address (#2521); pointer and keys report it in navigation. */
  userActed(): void;
  matchScreens: Pick<MatchScreens, 'controlHint' | 'rotateHint' | 'tournamentOverlay' | 'onlinePause' | 'appControls' | 'gameOver' | 'onlineEnd' | 'quickBar' | 'linkStatus' | 'matchViewers' | 'tiltHud' | 'hud'>;
}

/** Input, settings UI, the frame loop callbacks and the viewport handler. */
export function buildInput(h: InputInputs): InputGroup {
  const { app, S, canvas, devs, match, blobs, isBot, twoHumans } = h.core.host;
  const { effectiveSelection, secret } = h.core.profiles;
  const { session } = h.match;
  const { menu } = h.menu;
  const inputActions = createInputActions({ menu: { menuOpen: () => menu.menuOpen(), menuBack: () => menu.menuBack(), kbRefocus: () => menu.kbRefocus() }, state: () => ({ mode: S.mode, phase: match.phase }), toMainMenu: session.toMainMenu, pauseGame: session.pauseGame });
  // A team match (#3000) reads keys and gamepads by itself (`input/team.ts`); only touch or tilt of its one person comes in on side 0.
  const seats = () => teamMatch(S)?.seats, body = () => (['touch', 'tilt'] as const).filter(d => seats()?.includes(d));
  const inputEnv = { devs, isBot: (i: number) => seats() ? i === 1 || !body().length : isBot(i), twoHumans: () => !seats() && twoHumans(), selection: () => seats() ? body() : effectiveSelection() };
  const touchStore = createTouchLayoutStore(localStorageKv());
  const inputApi = attachInput({
    env: inputEnv,
    reactionsOn: () => visibleFeatures(S).reactions,
    touchJump: () => S.touchJump,
    touchLayout: () => ({ fixed: S.touchFixed, autoHide: S.touchAutoHide }),
    touchPlaces: touchStore.load,
    tiltSensitivity: () => S.tiltSensitivity,
    bindings: () => S.bindings,
    padClaims: () => S.padClaims,
    canvas: canvas(),
    menuOpen: menu.menuOpen,
    tourHidden: () => !menu.tourOpen(),
    phase: () => match.phase,
    mode: () => S.mode,
    blobX: i => pointerBlobX(S, i),
    blobSize: () => ownBodyK(ruleInputs(S)),
    startOrRestart: session.startOrRestart,
    escape: inputActions.escape,
    menuKey: menu.menuKey,
    // While waiting, only Back and confirmation of the revealed Cancel control can act.
    menuAction: action => {
      if (session.starting()) {
        if (action === 'back' || (action === 'confirm' && document.activeElement?.id === 'start-wait-cancel')) session.cancelStart();
        return;
      }
      menu.menuAction(action);
    },
    pauseGame: session.pauseGame,
    // A pad lost in a local match: the open pause names the side and what became of its pad (#2573).
    padLostChanged: () => h.menuScreens.pauseMenu.render(),
    padPause: () => { menu.noteInput('other'); session.pauseGame(); menu.kbRefocus(); },
    // A pad press skips the result board's XP bar like a key or a tap (#2300); the press still does its own job.
    padJump: pad => teamPad.take(pad),
    padPress: () => { h.userActed(); skipAwardAnimations(); },
    autoPause: inputActions.autoPause,
    gamepadActive: a => h.matchScreens.controlHint.setGamepad(a),
    tiltPermission: state => { if (state === 'granted') app.ui.tiltDenied = false; createTiltPermissionHandler(h.routing.tiltDenied)(state); },
    sceneClick: h.routing.scene.sceneClick,
  });
  const settingsUi = createSettingsUi({
    app, router: h.routing.router, home: h.routing.home, menu, menuEl, menuButton: menuBtn, settings: h.profileScreens.settingsScreen, whenSettings: then => { h.profileScreens.lazy.when('m-settings', then); }, mainMenu: h.menuScreens.mainMenu,
    onlineStatus: h.menuScreens.onlineStatus, screens: h.routing.screenHandles, tournament: h.matchScreens.tournamentOverlay, onlinePause: h.matchScreens.onlinePause, controls: h.matchScreens.appControls, pauseGame: session.pauseGame,
    releaseInputs: () => { releasePointerLock(); inputApi.resetAll(); },
  });
  h.routing.updateSettingsUiSlot.bind(settingsUi.update);
  settingsUi.update();
  const pickRef: { pick: (i: number, slot: number) => void } = { pick: () => {} };
  const wheels = [0, 1].map(i => mountReactionWheel(document.body, slot => pickRef.pick(i, slot))) as [ReturnType<typeof mountReactionWheel>, ReturnType<typeof mountReactionWheel>];
  const reactionUi = createReactionController({
    app, intents: inputApi.reactions, wheels, button: document.getElementById('react-btn')!,
    touchSide: () => [0, 1].find(i => usesSource(inputEnv, i, 'touch') || usesSource(inputEnv, i, 'tilt')) ?? -1,
    twoHumans: inputEnv.twoHumans,
    anchor: side => {
      const rect = canvas().getBoundingClientRect(), b = blobs[side];
      return { x: rect.left + view.ox + b.x * view.s, y: rect.top + view.oy + (b.y - 70) * view.s };
    },
    now: () => performance.now(),
    onSent: () => secret('reactions'),
  });
  pickRef.pick = reactionUi.pick;
  const frame = createFrameLoop({ ...h, inputApi, settingsUi }, reactionUi);
  attachZoomLock(menuEl, document.querySelector<HTMLMetaElement>('meta[name=viewport]'));
  attachViewport(createResizeHandler({ resizeCanvas: () => { resize(canvas()); h.routing.menuSceneLayout.invalidate(); if (menu.menuOpen()) h.routing.menuSceneLayout.settle(); }, visibleScreen: () => menu.menuOpen() ? h.routing.router.visible() : null, reorientWardrobe: h.routing.wardrobe.reorient, reorientHome: h.routing.homeCamera.reorient, homeBackdrop: id => h.routing.screenCamera.isHome(id, S.match.phase),
    rerenderZoom: open => { if (open === 'm-zoom') h.profileScreens.zoomBar.render(); else h.profileScreens.settingsScreen.render(); } }));
  return { inputApi, settingsUi, frame };
}

function createFrameLoop(h: InputInputs & Pick<InputGroup, 'inputApi' | 'settingsUi'>, reactionUi: { update(): void }): ReturnType<typeof createFrame> {
  const { app, S, ctx, CLOUDS, GLITTER, sandTex } = h.core.host;
  const { menu } = h.menu;
  const { inputApi } = h;
  const { hud } = h.matchScreens;
  /** Per tick (#2164): a match is on screen (no menu, replay, game-over board or tournament overview) on a portrait phone, and the control hint has gone (#3158). */
  const renderRotateHint = (): void => {
    // The debug harness keeps it off, like bot reactions, so the portrait mobile scenes stay fixed; the catalog case shows it.
    const inMatch = !h.match.debug.on && !S.replayPlayer && !menu.menuOpen() && matchLiveness(S).live;
    h.matchScreens.rotateHint.update(inMatch && !h.matchScreens.controlHint.showing(), hud.size() === 'phone' && hud.portrait());
  };
  return createFrame({
    scenery: { clouds: CLOUDS, glitter: GLITTER, sandTex },
    hud: gameView.current,
    seasons: h.match.seasons, reducedMotion: h.match.reducedMotion, reactionUi,
    // Bot reactions draw from their own cosmetic stream, never the sim's or the effects'. The debug harness keeps them off so reference scenes stay fixed.
    botReactionRand: h.match.debug.on ? undefined : (rng => () => rng.next())(createFxRng()),
    hudObstruction: h.matchScreens.appControls.bounds, hudSize: h.matchScreens.hud.size, hudSafeTop: h.matchScreens.hud.safeTop, hudLine: h.matchScreens.hud.line,
    fxRng: h.match.fxRng, scenerySeed: sceneryFrom(h.match.debug.scenerySeed ?? h.match.fxSeed),   // local and tournament matches keep their own scenery, from the random fx seed
    renderMatchStatus: () => h.menuScreens.matchStatus.render(),
    zoomBarShown: () => menu.menuOpen() && !h.profileScreens.zoomBar.el.hidden,
    cancelZoomBar: () => h.profileScreens.zoomBar.cancel(),
    pollReplayMenu: inputApi.pad.pollMenu,
    renderReplayViewer: () => { if (!h.profileScreens.replayViewer.el.hidden) h.profileScreens.replayViewer.render(); if (!h.profileScreens.watchView.el.hidden) h.profileScreens.watchView.tick(); },
    menuColorPreview: () => h.profileScreens.inventory.previewColor,
    menuBallPreview: () => h.profileScreens.inventory.previewBall, menuBallPlacement: h.routing.menuSceneLayout.ball,
    attract: h.routing.attract,
    screenCamera: h.routing.screenCamera,
    sceneryView: h.routing.sceneryView,
    homeView: () => { const { width, height } = h.routing.menuSceneLayout.home(); return { width, height, camera: h.routing.homeCamera.target() }; },
    app, visibleScreen: () => menu.menuOpen() ? h.routing.router.visible() : null, input: inputApi, sinks: h.match.sinks, openMatch: h.match.deps.openMatch, renderGameOver: () => { h.matchScreens.gameOver.render(); renderRotateHint(); }, renderOnlineOverlays: () => { h.settingsUi.syncLifecycle(); menu.syncButton(); h.matchScreens.onlineEnd.handle.render(); h.matchScreens.onlinePause.render(); h.matchScreens.quickBar.render(); h.matchScreens.linkStatus.render(); h.matchScreens.matchViewers.render(matchViewers(app, h.online.online.service?.viewers())); h.settingsUi.update(); }, ctx: ctx(),
    // Per tick: update the tilt buttons and the hint variant (idempotent, writes only on change)
    syncTiltUi() {
      const wanted = inputApi.tilt.wanted();
      h.matchScreens.controlHint.setTilt(wanted);
      h.matchScreens.tiltHud.update(wanted && !menu.menuOpen(), inputApi.tilt.permission() === 'needed');
    },
  });
}
